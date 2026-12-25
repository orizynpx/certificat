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
import type { CustomFontByteLoader } from "@/lib/rendering/font-loader";
import { createUserCustomFontLoader } from "@/lib/rendering/server-font-loader";
import { renderTextOverlayPng } from "@/lib/rendering/svg-text-renderer";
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
  loadCustomFontBytes?: CustomFontByteLoader;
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
      const textOverlayPng = await renderTextOverlayPng({
        canvasWidth: safeCanvasWidth,
        canvasHeight: safeCanvasHeight,
        elements: sortedVisible,
        placeholderData: sampleData,
        fallbackToFieldToken: true,
        loadCustomFontBytes: options.loadCustomFontBytes,
      });
      if (textOverlayPng) {
        composites.push({ input: textOverlayPng, left: 0, top: 0 });
      }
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
      loadCustomFontBytes:
        input.options?.loadCustomFontBytes ??
        createUserCustomFontLoader(input.userId),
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
