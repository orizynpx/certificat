import fs from "node:fs/promises";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import sharp, { type OverlayOptions } from "sharp";
import type {
  DesignElementStyles,
  DesignElementType,
  ExportFormat,
} from "@/db/schema";
import type { CustomFontByteLoader } from "@/lib/rendering/font-loader";
import { renderTextOverlayPng } from "@/lib/rendering/svg-text-renderer";
import { resolveStorageKey } from "@/lib/storage";

export const DEFAULT_EXPORT_RETENTION_HOURS = 48;
export const MIN_EXPORT_RETENTION_HOURS = 24;
export const MAX_EXPORT_RETENTION_HOURS = 72;

/**
 * Hard ceiling for a single ZIP part (2 GiB). Large bulk exports are split into
 * sequential ZIP parts below this limit so no single archive exceeds 2 GB.
 */
export const MAX_EXPORT_ZIP_PART_BYTES = 2 * 1024 * 1024 * 1024;

/**
 * Default per-part target, leaving headroom for ZIP central-directory entries
 * and DEFLATE overhead so generated parts stay safely below the hard ceiling.
 */
export const DEFAULT_MAX_EXPORT_ZIP_PART_BYTES = 1_900_000_000;

const ZIP_ENTRY_OVERHEAD_BYTES = 1024;

export interface BulkRenderableElement {
  id?: string;
  type: DesignElementType;
  fieldKey: string | null;
  content: string | null;
  posX: number;
  posY: number;
  width: number;
  height: number;
  rotation: number;
  zIndex: number;
  isVisible: boolean;
  styles: DesignElementStyles;
}

export interface BulkExportRowPayload {
  /** Resolved placeholder values (`fieldKey -> cellValue`). */
  placeholderData: Record<string, string>;
  /** Combined lookup for filename pattern tokens (`fieldKey` + raw column headers). */
  filenameTokens: Record<string, string>;
}

export interface BuildBulkZipInput {
  backgroundBuffer: Buffer;
  canvasWidth: number;
  canvasHeight: number;
  elements: BulkRenderableElement[];
  rows: BulkExportRowPayload[];
  format: ExportFormat;
  filenamePattern: string;
  /** Owning user ID used to enforce storage key ownership on image overlays (Principle II). */
  ownerUserId?: string;
  /** Optional custom font loader supplying user-uploaded `.ttf`/`.woff2` bytes for rendering parity. */
  loadCustomFontBytes?: CustomFontByteLoader;
  onRowProcessed?: (processedCount: number) => void | Promise<void>;
  shouldAbort?: () => boolean | Promise<boolean>;
  /**
   * Target estimated byte size per ZIP part. Defaults to just under 2 GB so
   * large exports are automatically split into multiple archives.
   */
  maxZipPartBytes?: number;
  /**
   * Called as each ZIP part is finalized so callers can persist it and release
   * the buffer before the next part is rendered.
   */
  onPartReady?: (part: BuildBulkZipPart) => void | Promise<void>;
}

export interface BuildBulkZipPart {
  /** 1-based sequential part number. */
  partNumber: number;
  zipBuffer: Buffer;
  filenames: string[];
  /** Number of rows packaged in this part. */
  rowCount: number;
  /** 0-based inclusive start row index within the original row list. */
  startRowIndex: number;
  /** 0-based exclusive end row index within the original row list. */
  endRowIndex: number;
  byteLength: number;
}

export type BuildBulkZipPartSummary = Omit<BuildBulkZipPart, "zipBuffer">;

export interface BuildBulkZipResult {
  zipBuffer: Buffer;
  filenames: string[];
  processedCount: number;
}

export interface BuildBulkZipPartsResult {
  parts: BuildBulkZipPartSummary[];
  filenames: string[];
  processedCount: number;
}

export class ExportAbortedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportAbortedError";
  }
}

/**
 * Returns the configured export retention window clamped to [24, 72] hours
 * per FR-054 and `spec.md` Assumptions (default 48h).
 */
export function getExportRetentionHours(): number {
  const raw = process.env.EXPORT_RETENTION_HOURS;
  if (!raw) return DEFAULT_EXPORT_RETENTION_HOURS;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_EXPORT_RETENTION_HOURS;
  return Math.min(
    MAX_EXPORT_RETENTION_HOURS,
    Math.max(MIN_EXPORT_RETENTION_HOURS, parsed),
  );
}

export function computeExportExpiresAt(fromDate = new Date()): Date {
  const hours = getExportRetentionHours();
  return new Date(fromDate.getTime() + hours * 60 * 60 * 1000);
}

function sanitizeFilenameBase(raw: string, fallbackIndex: number): string {
  // Replace path separators, Windows/ZIP reserved characters, and control chars.
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._]+|[._]+$/g, "")
    .slice(0, 120);

  return cleaned.length > 0 ? cleaned : `item_${fallbackIndex + 1}`;
}

/**
 * Interpolates a filename pattern (e.g. `{recipient_name}_certificate`) with row values
 * and auto-appends unique numeric suffixes (`-1`, `-2`, ...) on collisions within the ZIP
 * archive per FR-050 and FR-058.
 */
export function resolveUniqueExportFilename(
  pattern: string,
  tokens: Record<string, string>,
  rowIndex: number,
  extension: ExportFormat,
  usedFilenamesLower: Set<string>,
): string {
  const trimmedPattern = pattern.trim() || "{recipient_name}";

  // Support both `{key}` and `{{key}}` placeholder syntaxes.
  const interpolated = trimmedPattern.replace(
    /\{\{?\s*([^{}]+?)\s*\}?\}/g,
    (_match, rawKey: string) => {
      const key = rawKey.trim();
      if (key in tokens) {
        return tokens[key] ?? "";
      }
      // Case-insensitive lookup fallback
      const lowerKey = key.toLowerCase();
      for (const [tokenKey, tokenVal] of Object.entries(tokens)) {
        if (tokenKey.toLowerCase() === lowerKey) {
          return tokenVal ?? "";
        }
      }
      return "";
    },
  );

  // Strip a duplicate trailing extension if user included `.png`/`.jpeg`/`.pdf` in pattern.
  const withoutExt = interpolated.replace(/\.(png|jpe?g|pdf)$/i, "");
  const baseName = sanitizeFilenameBase(withoutExt, rowIndex);

  let candidate = `${baseName}.${extension}`;
  let collisionSuffix = 1;

  while (usedFilenamesLower.has(candidate.toLowerCase())) {
    candidate = `${baseName}-${collisionSuffix}.${extension}`;
    collisionSuffix += 1;
  }

  usedFilenamesLower.add(candidate.toLowerCase());
  return candidate;
}

async function prepareStaticImageComposites(
  elements: BulkRenderableElement[],
  canvasWidth: number,
  canvasHeight: number,
  ownerUserId?: string,
): Promise<OverlayOptions[]> {
  const composites: OverlayOptions[] = [];

  for (const el of elements) {
    if (!el.isVisible || el.type !== "image" || !el.content) continue;
    try {
      const targetWidth = Math.max(1, Math.round(el.width));
      const targetHeight = Math.max(1, Math.round(el.height));
      const posX = Math.round(el.posX);
      const posY = Math.round(el.posY);

      if (ownerUserId) {
        const normalized = el.content.replaceAll("\\", "/").replace(/^\/+/, "");
        const [category, ownerSegment] = normalized.split("/");
        if (category !== "assets" || ownerSegment !== ownerUserId) {
          // Refuse cross-tenant or unauthorized storage keys (Principle II)
          continue;
        }
      }

      const assetPath = resolveStorageKey(el.content);
      const assetBuffer = await fs.readFile(assetPath);

      let overlayPipeline = sharp(assetBuffer).resize(
        targetWidth,
        targetHeight,
        {
          fit:
            el.styles.objectFit === "cover"
              ? "cover"
              : el.styles.objectFit === "fill"
                ? "fill"
                : "inside",
        },
      );

      if (el.rotation !== 0) {
        overlayPipeline = overlayPipeline.rotate(el.rotation, {
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        });
      }

      const { data: overlayBuf, info } = await overlayPipeline
        .png()
        .toBuffer({ resolveWithObject: true });

      const cropLeft = Math.max(0, -posX);
      const cropTop = Math.max(0, -posY);
      const destLeft = Math.max(0, posX);
      const destTop = Math.max(0, posY);

      const visibleWidth = Math.min(
        info.width - cropLeft,
        canvasWidth - destLeft,
      );
      const visibleHeight = Math.min(
        info.height - cropTop,
        canvasHeight - destTop,
      );

      if (visibleWidth <= 0 || visibleHeight <= 0) {
        continue;
      }

      const finalInput =
        cropLeft > 0 ||
        cropTop > 0 ||
        visibleWidth < info.width ||
        visibleHeight < info.height
          ? await sharp(overlayBuf)
              .extract({
                left: cropLeft,
                top: cropTop,
                width: visibleWidth,
                height: visibleHeight,
              })
              .png()
              .toBuffer()
          : overlayBuf;

      composites.push({
        input: finalInput,
        left: destLeft,
        top: destTop,
      });
    } catch {
      // Skip missing or external overlay assets gracefully
    }
  }

  return composites;
}

/**
 * Renders every selected row into an individual PNG, JPEG, or single-page 96 DPI PDF
 * and packages them into ZIP archives using `jszip` (Principle VII, FR-046–FR-050, FR-058).
 * Never creates a merged multi-page PDF and imposes no artificial row cap (FR-056):
 * when a ZIP part would approach the 2 GB size limit, output continues in a new part.
 */
export async function buildBulkExportZipParts(
  input: BuildBulkZipInput,
): Promise<BuildBulkZipPartsResult> {
  const safeCanvasWidth = Math.max(1, Math.round(input.canvasWidth));
  const safeCanvasHeight = Math.max(1, Math.round(input.canvasHeight));
  const maxPartBytes = Math.max(
    1,
    Math.floor(
      input.maxZipPartBytes ?? DEFAULT_MAX_EXPORT_ZIP_PART_BYTES,
    ),
  );

  const sortedElements = [...input.elements].sort(
    (a, b) => a.zIndex - b.zIndex,
  );

  // Pre-bake base background + static image overlays once for fast multi-row throughput.
  const staticImageComposites = await prepareStaticImageComposites(
    sortedElements,
    safeCanvasWidth,
    safeCanvasHeight,
    input.ownerUserId,
  );

  const baseCanvasPng = await sharp(input.backgroundBuffer)
    .resize(safeCanvasWidth, safeCanvasHeight, { fit: "fill" })
    .composite(staticImageComposites)
    .png()
    .toBuffer();

  const usedFilenamesLower = new Set<string>();
  const partSummaries: BuildBulkZipPartSummary[] = [];
  const allFilenames: string[] = [];
  let processedCount = 0;

  let zip = new JSZip();
  let currentEstimatedBytes = 0;
  let currentRowCount = 0;
  let currentPartStartRowIndex = 0;
  let currentPartFilenames: string[] = [];

  const flushPart = async (endRowIndex: number): Promise<void> => {
    // Never emit a trailing empty part after a size-triggered flush.
    if (currentRowCount === 0 && partSummaries.length > 0) return;

    if (input.shouldAbort && (await input.shouldAbort())) {
      throw new ExportAbortedError(
        "Export aborted because the design was deleted.",
      );
    }

    const zipBuffer = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });
    const partNumber = partSummaries.length + 1;
    const partFilenames = [...currentPartFilenames];
    const part: BuildBulkZipPart = {
      partNumber,
      zipBuffer,
      filenames: partFilenames,
      rowCount: currentRowCount,
      startRowIndex: currentPartStartRowIndex,
      endRowIndex,
      byteLength: zipBuffer.byteLength,
    };

    partSummaries.push({
      partNumber,
      filenames: partFilenames,
      rowCount: currentRowCount,
      startRowIndex: currentPartStartRowIndex,
      endRowIndex,
      byteLength: zipBuffer.byteLength,
    });
    allFilenames.push(...partFilenames);

    if (input.onPartReady) {
      await input.onPartReady(part);
    }

    zip = new JSZip();
    currentEstimatedBytes = 0;
    currentRowCount = 0;
    currentPartStartRowIndex = endRowIndex;
    currentPartFilenames = [];
  };

  for (let i = 0; i < input.rows.length; i += 1) {
    if (input.shouldAbort && (await input.shouldAbort())) {
      throw new ExportAbortedError(
        "Export aborted because the design was deleted.",
      );
    }

    const row = input.rows[i];
    const textOverlayPng = await renderTextOverlayPng({
      canvasWidth: safeCanvasWidth,
      canvasHeight: safeCanvasHeight,
      elements: sortedElements,
      placeholderData: row.placeholderData,
      fallbackToFieldToken: false,
      loadCustomFontBytes: input.loadCustomFontBytes,
    });

    const pipeline = textOverlayPng
      ? sharp(baseCanvasPng).composite([
          { input: textOverlayPng, left: 0, top: 0 },
        ])
      : sharp(baseCanvasPng);

    let fileBuffer: Buffer;

    if (input.format === "jpeg") {
      fileBuffer = await pipeline
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 92 })
        .toBuffer();
    } else if (input.format === "png") {
      fileBuffer = await pipeline.png().toBuffer();
    } else {
      // Single-page PDF sized to canvas converted at 96 DPI (1 CSS px = 0.75 pt) per FR-047.
      const pngBuffer = await pipeline.png().toBuffer();
      const pdfDoc = await PDFDocument.create();
      const pageWidthPt = safeCanvasWidth * 0.75;
      const pageHeightPt = safeCanvasHeight * 0.75;
      const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
      const embeddedPng = await pdfDoc.embedPng(pngBuffer);
      page.drawImage(embeddedPng, {
        x: 0,
        y: 0,
        width: pageWidthPt,
        height: pageHeightPt,
      });
      const pdfBytes = await pdfDoc.save();
      fileBuffer = Buffer.from(pdfBytes);
    }

    const entryFilename = resolveUniqueExportFilename(
      input.filenamePattern,
      row.filenameTokens,
      i,
      input.format,
      usedFilenamesLower,
    );

    const entryEstimatedBytes =
      fileBuffer.byteLength + ZIP_ENTRY_OVERHEAD_BYTES;

    if (
      currentRowCount > 0 &&
      currentEstimatedBytes + entryEstimatedBytes > maxPartBytes
    ) {
      await flushPart(i);
    }

    zip.file(entryFilename, fileBuffer, { binary: true });
    currentPartFilenames.push(entryFilename);
    currentEstimatedBytes += entryEstimatedBytes;
    currentRowCount += 1;

    processedCount += 1;
    if (input.onRowProcessed) {
      await input.onRowProcessed(processedCount);
    }
  }

  await flushPart(input.rows.length);

  return {
    parts: partSummaries,
    filenames: allFilenames,
    processedCount,
  };
}

/**
 * Convenience wrapper returning a single ZIP archive for backwards compatibility.
 * Throws if the export exceeds the single-archive size limit; use
 * `buildBulkExportZipParts` for size-aware multi-part archives.
 */
export async function buildBulkExportZip(
  input: BuildBulkZipInput,
): Promise<BuildBulkZipResult> {
  const zipBuffers: Buffer[] = [];
  const result = await buildBulkExportZipParts({
    ...input,
    onPartReady: async (part) => {
      zipBuffers.push(part.zipBuffer);
      await input.onPartReady?.(part);
    },
  });

  if (zipBuffers.length !== 1) {
    throw new Error(
      `Bulk export produced ${zipBuffers.length} ZIP parts; use buildBulkExportZipParts to retrieve multi-part archives.`,
    );
  }

  return {
    zipBuffer: zipBuffers[0],
    filenames: result.filenames,
    processedCount: result.processedCount,
  };
}
