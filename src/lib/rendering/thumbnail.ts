import fs from "node:fs/promises";
import path from "node:path";
import { and, asc, eq } from "drizzle-orm";
import sharp, { type OverlayOptions } from "sharp";
import { db } from "@/db/client";
import {
  designElements,
  designs,
  type DesignElementStyles,
  type DesignElementType,
} from "@/db/schema";
import { measureAndLayoutText } from "@/lib/rendering/text-measurement";
import {
  initStorage,
  resolveStoragePath,
  toStorageKey,
} from "@/lib/storage";
import { assertStorageKeyOwnership } from "@/server/auth-guard";

export const THUMBNAIL_MAX_DIMENSION_PX = 400;
export const THUMBNAIL_JPEG_QUALITY = 80;

export interface ThumbnailRenderableElement {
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

export interface GenerateThumbnailOptions {
  maxDimensionPx?: number;
  quality?: number;
  sampleData?: Record<string, string>;
  ownerUserId?: string;
}

export interface GeneratedThumbnailBuffer {
  buffer: Buffer;
  width: number;
  height: number;
}

export interface GenerateAndSaveThumbnailInput {
  userId: string;
  designId: string;
  backgroundUrl: string;
  canvasWidth: number;
  canvasHeight: number;
  elements: ThumbnailRenderableElement[];
  options?: GenerateThumbnailOptions;
}

function escapeXml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function buildThumbnailTextSvgOverlay(
  canvasWidth: number,
  canvasHeight: number,
  elements: ThumbnailRenderableElement[],
  sampleData: Record<string, string>,
): Buffer {
  const parts: string[] = [];

  for (const el of elements) {
    if (!el.isVisible || el.type === "image") continue;

    const text =
      el.type === "placeholder"
        ? (sampleData[el.fieldKey ?? ""] ?? `{${el.fieldKey ?? "field"}}`)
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

async function prepareImageOverlayComposite(
  el: ThumbnailRenderableElement,
  canvasWidth: number,
  canvasHeight: number,
  ownerUserId?: string,
): Promise<OverlayOptions | null> {
  if (!el.content) return null;

  const targetWidth = Math.max(1, Math.round(el.width));
  const targetHeight = Math.max(1, Math.round(el.height));
  const posX = Math.round(el.posX);
  const posY = Math.round(el.posY);

  const assetPath = ownerUserId
    ? assertStorageKeyOwnership(el.content, ownerUserId, ["assets"])
    : assertStorageKeyOwnership(el.content, el.content.split("/")[1] ?? "", [
        "assets",
      ]);
  const assetBuffer = await fs.readFile(assetPath);

  let overlayPipeline = sharp(assetBuffer).resize(targetWidth, targetHeight, {
    fit:
      el.styles.objectFit === "cover"
        ? "cover"
        : el.styles.objectFit === "fill"
          ? "fill"
          : "inside",
  });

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

  const visibleWidth = Math.min(info.width - cropLeft, canvasWidth - destLeft);
  const visibleHeight = Math.min(info.height - cropTop, canvasHeight - destTop);

  if (visibleWidth <= 0 || visibleHeight <= 0) {
    return null;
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

  return {
    input: finalInput,
    left: destLeft,
    top: destTop,
  };
}

/**
 * Renders a ~400px JPEG thumbnail buffer for a design and its elements per
 * Constitution Principle VI and FR-017.
 */
export async function generateThumbnailBuffer(
  backgroundBuffer: Buffer,
  canvasWidth: number,
  canvasHeight: number,
  elements: ThumbnailRenderableElement[],
  options: GenerateThumbnailOptions = {},
): Promise<GeneratedThumbnailBuffer> {
  const maxDimension = Math.max(
    1,
    options.maxDimensionPx ?? THUMBNAIL_MAX_DIMENSION_PX,
  );
  const quality = options.quality ?? THUMBNAIL_JPEG_QUALITY;
  const sampleData = options.sampleData ?? {};

  const sortedVisible = [...elements]
    .filter((el) => el.isVisible)
    .sort((a, b) => a.zIndex - b.zIndex);

  const safeCanvasWidth = Math.max(1, Math.round(canvasWidth));
  const safeCanvasHeight = Math.max(1, Math.round(canvasHeight));

  let sourceForThumbnail: Buffer;

  if (sortedVisible.length === 0) {
    sourceForThumbnail = backgroundBuffer;
  } else {
    const composites: OverlayOptions[] = [];

    for (const el of sortedVisible) {
      if (el.type !== "image") continue;
      try {
        const composite = await prepareImageOverlayComposite(
          el,
          safeCanvasWidth,
          safeCanvasHeight,
          options.ownerUserId,
        );
        if (composite) {
          composites.push(composite);
        }
      } catch {
        // Skip missing or external overlay assets gracefully so saves are never blocked
      }
    }

    const hasVisibleText = sortedVisible.some((el) => el.type !== "image");
    if (hasVisibleText) {
      const textSvg = buildThumbnailTextSvgOverlay(
        safeCanvasWidth,
        safeCanvasHeight,
        sortedVisible,
        sampleData,
      );
      composites.push({ input: textSvg, left: 0, top: 0 });
    }

    // Two-pass Sharp pipeline: composite at intrinsic canvas size first,
    // then downscale to ~400px JPEG so overlays match intrinsic coordinates.
    sourceForThumbnail = await sharp(backgroundBuffer)
      .resize(safeCanvasWidth, safeCanvasHeight, { fit: "fill" })
      .composite(composites)
      .png()
      .toBuffer();
  }

  const { data, info } = await sharp(sourceForThumbnail)
    .resize({
      width: maxDimension,
      height: maxDimension,
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality })
    .toBuffer({ resolveWithObject: true });

  return {
    buffer: data,
    width: info.width,
    height: info.height,
  };
}

/**
 * Generates a ~400px JPEG preview thumbnail from stored design assets and
 * atomically writes it into the `thumbnails` storage volume category.
 * Returns the normalized relative storage key (`thumbnails/<userId>/<designId>.jpg`).
 */
export async function generateAndSaveDesignThumbnail(
  input: GenerateAndSaveThumbnailInput,
): Promise<{ thumbnailUrl: string; width: number; height: number }> {
  const bgPath = assertStorageKeyOwnership(input.backgroundUrl, input.userId, [
    "backgrounds",
  ]);
  const bgBuffer = await fs.readFile(bgPath);

  const rendered = await generateThumbnailBuffer(
    bgBuffer,
    input.canvasWidth,
    input.canvasHeight,
    input.elements,
    {
      ...input.options,
      ownerUserId: input.userId,
    },
  );

  await initStorage();
  const filename = `${input.designId}.jpg`;
  const destPath = resolveStoragePath("thumbnails", input.userId, filename);
  await fs.mkdir(path.dirname(destPath), { recursive: true });

  const tempPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, rendered.buffer);
  await fs.rename(tempPath, destPath);

  return {
    thumbnailUrl: toStorageKey("thumbnails", input.userId, filename),
    width: rendered.width,
    height: rendered.height,
  };
}

/**
 * Regenerates a design's ~400px JPEG thumbnail and persists `designs.thumbnail_url`.
 * Enforces ownership against `userId`.
 */
export async function refreshDesignThumbnail(
  designId: string,
  userId: string,
  elementsOverride?: ThumbnailRenderableElement[],
): Promise<{ thumbnailUrl: string; width: number; height: number }> {
  const [design] = await db
    .select()
    .from(designs)
    .where(and(eq(designs.id, designId), eq(designs.userId, userId)))
    .limit(1);

  if (!design) {
    throw new Error("Design not found.");
  }

  const elements: ThumbnailRenderableElement[] =
    elementsOverride ??
    (await db
      .select()
      .from(designElements)
      .where(eq(designElements.designId, design.id))
      .orderBy(asc(designElements.zIndex), asc(designElements.createdAt)));

  const result = await generateAndSaveDesignThumbnail({
    userId,
    designId: design.id,
    backgroundUrl: design.backgroundUrl,
    canvasWidth: design.canvasWidth,
    canvasHeight: design.canvasHeight,
    elements,
  });

  await db
    .update(designs)
    .set({ thumbnailUrl: result.thumbnailUrl })
    .where(and(eq(designs.id, design.id), eq(designs.userId, userId)));

  return result;
}
