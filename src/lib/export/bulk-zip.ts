import fs from "node:fs/promises";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import sharp, { type OverlayOptions } from "sharp";
import type {
  DesignElementStyles,
  DesignElementType,
  ExportFormat,
} from "@/db/schema";
import { measureAndLayoutText } from "@/lib/rendering/text-measurement";
import { resolveStorageKey } from "@/lib/storage";

export const DEFAULT_EXPORT_RETENTION_HOURS = 48;
export const MIN_EXPORT_RETENTION_HOURS = 24;
export const MAX_EXPORT_RETENTION_HOURS = 72;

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
  onRowProcessed?: (processedCount: number) => void | Promise<void>;
  shouldAbort?: () => boolean | Promise<boolean>;
}

export interface BuildBulkZipResult {
  zipBuffer: Buffer;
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

function escapeXml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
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

function buildTextSvgOverlay(
  canvasWidth: number,
  canvasHeight: number,
  elements: BulkRenderableElement[],
  placeholderData: Record<string, string>,
): Buffer {
  const parts: string[] = [];

  for (const el of elements) {
    if (!el.isVisible || el.type === "image") continue;

    const text =
      el.type === "placeholder"
        ? (placeholderData[el.fieldKey ?? ""] ?? "")
        : (el.content ?? "");

    if (!text) continue;

    const layout = measureAndLayoutText(text, el.width, el.height, {
      fontFamily: el.styles.fontFamily,
      fontSizePx: el.styles.fontSizePx ?? 48,
      minFontSizePx: el.styles.minFontSizePx,
      fontWeight: el.styles.fontWeight,
      fontStyle: el.styles.fontStyle,
      lineHeight: el.styles.lineHeight,
      letterSpacing: el.styles.letterSpacing,
      textAlign: el.styles.textAlign,
      verticalAlign: el.styles.verticalAlign,
      overflowMode: el.styles.overflowMode,
    });

    const anchor =
      el.styles.textAlign === "left"
        ? "start"
        : el.styles.textAlign === "right"
          ? "end"
          : "middle";
    const fontFamily = escapeXml(el.styles.fontFamily ?? "sans-serif");
    const color = escapeXml(el.styles.color ?? "#111827");
    const fontWeight = escapeXml(String(el.styles.fontWeight ?? 600));
    const fontStyle = escapeXml(el.styles.fontStyle ?? "normal");
    const opacity = el.styles.opacity ?? 1;
    const cx = el.posX + el.width / 2;
    const cy = el.posY + el.height / 2;

    const tspans = layout.measuredLines
      .map(
        (line) =>
          `<text x="${el.posX + line.x}" y="${el.posY + line.y}" text-anchor="${anchor}" dominant-baseline="central" font-family="${fontFamily}" font-size="${layout.finalFontSize}" font-weight="${fontWeight}" font-style="${fontStyle}" fill="${color}" opacity="${opacity}">${escapeXml(line.text)}</text>`,
      )
      .join("");

    if (el.rotation !== 0) {
      parts.push(
        `<g transform="rotate(${el.rotation} ${cx} ${cy})">${tspans}</g>`,
      );
    } else {
      parts.push(`<g>${tspans}</g>`);
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}">${parts.join("")}</svg>`;
  return Buffer.from(svg, "utf8");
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
 * and packages them into a single ZIP archive using `jszip` (Principle VII, FR-046–FR-050, FR-058).
 * Never creates a merged multi-page PDF and imposes no artificial batch-size cap (FR-056).
 */
export async function buildBulkExportZip(
  input: BuildBulkZipInput,
): Promise<BuildBulkZipResult> {
  const safeCanvasWidth = Math.max(1, Math.round(input.canvasWidth));
  const safeCanvasHeight = Math.max(1, Math.round(input.canvasHeight));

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

  const zip = new JSZip();
  const usedFilenamesLower = new Set<string>();
  const filenames: string[] = [];
  let processedCount = 0;

  for (let i = 0; i < input.rows.length; i += 1) {
    if (input.shouldAbort && (await input.shouldAbort())) {
      throw new ExportAbortedError(
        "Export aborted because the design was deleted.",
      );
    }

    const row = input.rows[i];
    const textSvg = buildTextSvgOverlay(
      safeCanvasWidth,
      safeCanvasHeight,
      sortedElements,
      row.placeholderData,
    );

    const pipeline = sharp(baseCanvasPng).composite([
      { input: textSvg, left: 0, top: 0 },
    ]);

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

    zip.file(entryFilename, fileBuffer, { binary: true });
    filenames.push(entryFilename);

    processedCount += 1;
    if (input.onRowProcessed) {
      await input.onRowProcessed(processedCount);
    }
  }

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

  return {
    zipBuffer,
    filenames,
    processedCount,
  };
}
