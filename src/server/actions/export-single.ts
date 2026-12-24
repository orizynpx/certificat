"use server";

import fs from "node:fs/promises";
import { asc, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import sharp, { type OverlayOptions } from "sharp";
import { db } from "@/db/client";
import {
  designElements,
  type DesignElementStyles,
  type DesignElementType,
  type ExportFormat,
} from "@/db/schema";
import { measureAndLayoutText } from "@/lib/rendering/text-measurement";
import {
  assertStorageKeyOwnership,
  requireOwnedDesign,
} from "@/server/auth-guard";

export interface RenderableElement {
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

export interface ExportSingleOptions {
  format: ExportFormat;
  sampleData?: Record<string, string>;
  elementsOverride?: RenderableElement[];
}

export interface ExportSingleResult {
  buffer: Buffer;
  mimeType: string;
  extension: ExportFormat;
  filename: string;
}

function escapeXml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function buildTextSvgOverlay(
  canvasWidth: number,
  canvasHeight: number,
  elements: RenderableElement[],
  sampleData: Record<string, string>,
): Buffer {
  const parts: string[] = [];

  for (const el of elements) {
    if (!el.isVisible || el.type === "image") continue;

    const text =
      el.type === "placeholder"
        ? (sampleData[el.fieldKey ?? ""] ?? `{${el.fieldKey ?? "field"}}`)
        : (el.content ?? "");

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

/**
 * Renders a single personalized certificate/design at intrinsic pixel dimensions
 * (PNG/JPEG) or 96 DPI single-page PDF (1 CSS px = 0.75 pt) per FR-043–FR-044.
 */
export async function renderSingleDesign(
  designId: string,
  options: ExportSingleOptions,
): Promise<ExportSingleResult> {
  const design = await requireOwnedDesign(designId);
  const sampleData = options.sampleData ?? {};

  const elements: RenderableElement[] =
    options.elementsOverride ??
    (await db
      .select()
      .from(designElements)
      .where(eq(designElements.designId, design.id))
      .orderBy(asc(designElements.zIndex), asc(designElements.createdAt)));

  const sortedElements = [...elements].sort((a, b) => a.zIndex - b.zIndex);
  const bgPath = assertStorageKeyOwnership(
    design.backgroundUrl,
    design.userId,
    ["backgrounds"],
  );
  const bgBuffer = await fs.readFile(bgPath);

  const composites: OverlayOptions[] = [];

  for (const el of sortedElements) {
    if (!el.isVisible || el.type !== "image" || !el.content) continue;
    try {
      const assetPath = assertStorageKeyOwnership(el.content, design.userId, [
        "assets",
      ]);
      const assetBuffer = await fs.readFile(assetPath);
      const resized = await sharp(assetBuffer)
        .resize(Math.max(1, Math.round(el.width)), Math.max(1, Math.round(el.height)), {
          fit: el.styles.objectFit === "cover" ? "cover" : el.styles.objectFit === "fill" ? "fill" : "inside",
        })
        .png()
        .toBuffer();

      composites.push({
        input: resized,
        left: Math.round(el.posX),
        top: Math.round(el.posY),
      });
    } catch {
      // Skip missing or external overlay assets gracefully
    }
  }

  const textSvg = buildTextSvgOverlay(
    design.canvasWidth,
    design.canvasHeight,
    sortedElements,
    sampleData,
  );
  composites.push({ input: textSvg, left: 0, top: 0 });

  const pipeline = sharp(bgBuffer)
    .resize(design.canvasWidth, design.canvasHeight, { fit: "fill" })
    .composite(composites);

  const safeTitle =
    design.title.replace(/[^a-z0-9-_]+/gi, "_").replace(/^_+|_+$/g, "") ||
    "design";

  if (options.format === "jpeg") {
    const buffer = await pipeline.jpeg({ quality: 92 }).toBuffer();
    return {
      buffer,
      mimeType: "image/jpeg",
      extension: "jpeg",
      filename: `${safeTitle}.jpeg`,
    };
  }

  const pngBuffer = await pipeline.png().toBuffer();

  if (options.format === "png") {
    return {
      buffer: pngBuffer,
      mimeType: "image/png",
      extension: "png",
      filename: `${safeTitle}.png`,
    };
  }

  // Single-page PDF sized to canvas at 96 DPI (1 CSS px = 0.75 pt) per FR-044
  const pdfDoc = await PDFDocument.create();
  const pageWidthPt = design.canvasWidth * 0.75;
  const pageHeightPt = design.canvasHeight * 0.75;
  const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
  const embeddedPng = await pdfDoc.embedPng(pngBuffer);
  page.drawImage(embeddedPng, {
    x: 0,
    y: 0,
    width: pageWidthPt,
    height: pageHeightPt,
  });

  const pdfBytes = await pdfDoc.save();
  return {
    buffer: Buffer.from(pdfBytes),
    mimeType: "application/pdf",
    extension: "pdf",
    filename: `${safeTitle}.pdf`,
  };
}

/**
 * Server action wrapper returning a base64-encoded export payload.
 */
export async function exportSingleDesignAction(
  designId: string,
  options: ExportSingleOptions,
) {
  const result = await renderSingleDesign(designId, options);
  return {
    base64: result.buffer.toString("base64"),
    mimeType: result.mimeType,
    filename: result.filename,
  };
}
