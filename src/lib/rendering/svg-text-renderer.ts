import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import type {
  DesignElementStyles,
  DesignElementType,
} from "@/db/schema";
import {
  measureTextWithFontFallback,
  type CustomFontByteLoader,
  type CustomFontFormat,
} from "@/lib/rendering/font-loader";

export interface TextOverlayElement {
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

export interface RenderTextOverlayInput {
  canvasWidth: number;
  canvasHeight: number;
  elements: readonly TextOverlayElement[];
  /** Values substituted for `placeholder` layers (`fieldKey -> value`). */
  placeholderData: Record<string, string>;
  /** When true, missing placeholder values render as `{fieldKey}` instead of empty string. */
  fallbackToFieldToken?: boolean;
  /** Optional user-scoped loader supplying exact uploaded `.ttf`/`.woff2` font bytes. */
  loadCustomFontBytes?: CustomFontByteLoader;
  /** Whether to also load OS system fonts for built-in fallbacks (default `true`). */
  loadSystemFonts?: boolean;
}

const WOFF2_CACHE = new Map<string, Buffer>();
const FONT_FILE_CACHE = new Map<string, string>();
const MAX_WOFF2_CACHE_ENTRIES = 64;
const RESVG_FONT_CACHE_DIR = path.join(os.tmpdir(), "certificat-resvg-fonts");

async function ensureResvgFontFile(ttfBuffer: Buffer): Promise<string> {
  const digest = crypto.createHash("sha256").update(ttfBuffer).digest("hex");
  const cachedPath = FONT_FILE_CACHE.get(digest);
  if (cachedPath) {
    try {
      await fs.access(cachedPath);
      return cachedPath;
    } catch {
      FONT_FILE_CACHE.delete(digest);
    }
  }

  await fs.mkdir(RESVG_FONT_CACHE_DIR, { recursive: true });
  const targetPath = path.join(RESVG_FONT_CACHE_DIR, `${digest}.ttf`);

  try {
    await fs.access(targetPath);
  } catch {
    const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tempPath, ttfBuffer);
    try {
      await fs.rename(tempPath, targetPath);
    } catch {
      await fs.unlink(tempPath).catch(() => undefined);
    }
  }

  if (FONT_FILE_CACHE.size >= MAX_WOFF2_CACHE_ENTRIES) {
    const oldest = FONT_FILE_CACHE.keys().next().value;
    if (oldest) FONT_FILE_CACHE.delete(oldest);
  }
  FONT_FILE_CACHE.set(digest, targetPath);
  return targetPath;
}

function escapeXml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function isWoff2Signature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x77 && // w
    bytes[1] === 0x4f && // O
    bytes[2] === 0x46 && // F
    bytes[3] === 0x32 // 2
  );
}

function decodeUtf16Be(bytes: Uint8Array, offset: number, length: number): string {
  let result = "";
  const end = Math.min(bytes.length, offset + length);
  for (let i = offset; i + 1 < end; i += 2) {
    const codeUnit = (bytes[i] << 8) | bytes[i + 1];
    if (codeUnit !== 0) {
      result += String.fromCharCode(codeUnit);
    }
  }
  return result.trim();
}

function decodeLatin1(bytes: Uint8Array, offset: number, length: number): string {
  let result = "";
  const end = Math.min(bytes.length, offset + length);
  for (let i = offset; i < end; i += 1) {
    const code = bytes[i];
    if (code !== 0) {
      result += String.fromCharCode(code);
    }
  }
  return result.trim();
}

/**
 * Extracts all candidate internal font family names (`nameID = 16` Typographic
 * Family and `nameID = 1` Font Family, deduplicated in priority order) from an
 * OpenType/TrueType (`ttf`/`otf`) `name` table so `resvg`'s `fontdb` always
 * matches uploaded custom fonts regardless of user display alias.
 */
export function readFontFamiliesFromTtfBytes(bytes: Uint8Array): string[] {
  if (bytes.length < 12) return [];

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = view.getUint16(4, false);
  if (numTables === 0 || 12 + numTables * 16 > bytes.length) {
    return [];
  }

  let nameTableOffset = -1;
  let nameTableLength = 0;

  for (let i = 0; i < numTables; i += 1) {
    const entryOffset = 12 + i * 16;
    const tag =
      String.fromCharCode(bytes[entryOffset]) +
      String.fromCharCode(bytes[entryOffset + 1]) +
      String.fromCharCode(bytes[entryOffset + 2]) +
      String.fromCharCode(bytes[entryOffset + 3]);

    if (tag === "name") {
      nameTableOffset = view.getUint32(entryOffset + 8, false);
      nameTableLength = view.getUint32(entryOffset + 12, false);
      break;
    }
  }

  if (
    nameTableOffset < 0 ||
    nameTableLength < 6 ||
    nameTableOffset + nameTableLength > bytes.length
  ) {
    return [];
  }

  const count = view.getUint16(nameTableOffset + 2, false);
  const stringStorageOffset =
    nameTableOffset + view.getUint16(nameTableOffset + 4, false);

  if (stringStorageOffset > nameTableOffset + nameTableLength) {
    return [];
  }

  const candidates: Array<{
    nameId: number;
    priority: number;
    value: string;
  }> = [];

  for (let i = 0; i < count; i += 1) {
    const recOffset = nameTableOffset + 6 + i * 12;
    if (recOffset + 12 > nameTableOffset + nameTableLength) break;

    const platformId = view.getUint16(recOffset, false);
    const encodingId = view.getUint16(recOffset + 2, false);
    const languageId = view.getUint16(recOffset + 4, false);
    const nameId = view.getUint16(recOffset + 6, false);
    const length = view.getUint16(recOffset + 8, false);
    const strOffset = stringStorageOffset + view.getUint16(recOffset + 10, false);

    if (nameId !== 1 && nameId !== 16) continue;
    if (length === 0 || strOffset + length > bytes.length) continue;

    let decoded = "";
    let priority = 0;

    if (platformId === 3 && (encodingId === 1 || encodingId === 10)) {
      decoded = decodeUtf16Be(bytes, strOffset, length);
      priority = languageId === 0x0409 ? 100 : 80;
    } else if (platformId === 0) {
      decoded = decodeUtf16Be(bytes, strOffset, length);
      priority = 70;
    } else if (platformId === 1 && encodingId === 0) {
      decoded = decodeLatin1(bytes, strOffset, length);
      priority = languageId === 0 ? 60 : 40;
    }

    if (decoded) {
      candidates.push({
        nameId,
        priority: priority + (nameId === 16 ? 10 : 0),
        value: decoded,
      });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const seen = new Set<string>();
  const families: string[] = [];
  for (const c of candidates) {
    const key = c.value.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      families.push(c.value);
    }
  }
  return families;
}

export function readFontFamilyFromTtfBytes(bytes: Uint8Array): string | null {
  return readFontFamiliesFromTtfBytes(bytes)[0] ?? null;
}

/**
 * Converts uploaded custom font bytes (`.ttf` or `.woff2`) into an uncompressed
 * TrueType/OpenType `Buffer` usable by `resvg`'s `fontdb`.
 */
export async function toResvgFontBuffer(
  bytes: Uint8Array,
  format: CustomFontFormat,
  cacheKey?: string,
): Promise<Buffer> {
  if (format !== "woff2" && !isWoff2Signature(bytes)) {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  const key =
    cacheKey ??
    `${bytes.byteLength}:${bytes[0] ?? 0}:${bytes[4] ?? 0}:${bytes[bytes.byteLength - 1] ?? 0}`;
  const cached = WOFF2_CACHE.get(key);
  if (cached) {
    return cached;
  }

  const wawoff2 = await import("wawoff2");
  const decompressed = await wawoff2.decompress(bytes);
  const result = Buffer.from(
    decompressed.buffer,
    decompressed.byteOffset,
    decompressed.byteLength,
  );

  if (WOFF2_CACHE.size >= MAX_WOFF2_CACHE_ENTRIES) {
    const oldestKey = WOFF2_CACHE.keys().next().value;
    if (oldestKey) WOFF2_CACHE.delete(oldestKey);
  }
  WOFF2_CACHE.set(key, result);
  return result;
}

function quoteCssFamily(family: string): string {
  const escaped = family.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
  return `'${escaped}'`;
}

/**
 * Renders all visible text layers onto a transparent PNG buffer of exact
 * `canvasWidth × canvasHeight` dimensions using `@resvg/resvg-js` with exact
 * uploaded custom font bytes (`.ttf` and `.woff2`).
 *
 * Unlike `sharp`/librsvg — which ignores SVG `@font-face` rules and drops custom
 * fonts in exports — `resvg` loads the user's exact font bytes directly into
 * `fontdb` so PNG, JPEG, PDF, bulk ZIP exports, and thumbnails match the editor.
 */
export async function renderTextOverlayPng(
  input: RenderTextOverlayInput,
): Promise<Buffer | null> {
  const safeWidth = Math.max(1, Math.round(input.canvasWidth));
  const safeHeight = Math.max(1, Math.round(input.canvasHeight));
  const parts: string[] = [];
  const loadedFontFiles = new Set<string>();

  for (const el of input.elements) {
    if (!el.isVisible || el.type === "image") continue;

    const text =
      el.type === "placeholder"
        ? (input.placeholderData[el.fieldKey ?? ""] ??
          (input.fallbackToFieldToken ? `{${el.fieldKey ?? "field"}}` : ""))
        : (el.content ?? "");

    if (!text) continue;

    const { layout, font } = await measureTextWithFontFallback(
      text,
      el.width,
      el.height,
      {
        fontFamily: el.styles.fontFamily,
        fontSizePx: el.styles.fontSizePx ?? 48,
        minFontSizePx: el.styles.minFontSizePx,
        maxLines: el.styles.maxLines,
        fontWeight: el.styles.fontWeight,
        fontStyle: el.styles.fontStyle,
        lineHeight: el.styles.lineHeight,
        letterSpacing: el.styles.letterSpacing,
        textAlign: el.styles.textAlign,
        verticalAlign: el.styles.verticalAlign,
        overflowMode: el.styles.overflowMode,
        overflow_behavior: el.styles.overflow_behavior,
      },
      { loadCustomFontBytes: input.loadCustomFontBytes },
    );

    let svgFontFamily = font.cssFontFamily;

    if (
      font.source === "custom" &&
      font.bytes &&
      (font.format === "ttf" || font.format === "woff2")
    ) {
      try {
        const ttfBuffer = await toResvgFontBuffer(
          font.bytes,
          font.format,
          `${font.resolvedFamily}:${font.bytes.byteLength}`,
        );
        const internalFamilies = readFontFamiliesFromTtfBytes(ttfBuffer);
        const fontFilePath = await ensureResvgFontFile(ttfBuffer);
        loadedFontFiles.add(fontFilePath);

        if (internalFamilies.length > 0) {
          const quotedFamilies = internalFamilies
            .map(quoteCssFamily)
            .join(", ");
          svgFontFamily = `${quotedFamilies}, ${font.cssFontFamily}`;
        }
      } catch (err) {
        console.warn(
          `[renderTextOverlayPng] Failed to prepare custom font "${font.resolvedFamily}", falling back:`,
          err,
        );
      }
    }

    const anchor =
      el.styles.textAlign === "left"
        ? "start"
        : el.styles.textAlign === "right"
          ? "end"
          : "middle";
    const fontFamilyAttr = escapeXml(svgFontFamily);
    const color = escapeXml(el.styles.color ?? "#111827");
    const fontWeight = escapeXml(String(el.styles.fontWeight ?? 600));
    const fontStyle = escapeXml(el.styles.fontStyle ?? "normal");
    const opacity = el.styles.opacity ?? 1;
    const cx = el.posX + el.width / 2;
    const cy = el.posY + el.height / 2;

    const tspans = layout.measuredLines
      .map(
        (line) =>
          `<text x="${el.posX + line.x}" y="${el.posY + line.y}" text-anchor="${anchor}" dominant-baseline="central" font-family="${fontFamilyAttr}" font-size="${layout.finalFontSize}" font-weight="${fontWeight}" font-style="${fontStyle}" fill="${color}" opacity="${opacity}">${escapeXml(line.text)}</text>`,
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

  if (parts.length === 0) {
    return null;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${safeWidth}" height="${safeHeight}" viewBox="0 0 ${safeWidth} ${safeHeight}">${parts.join("")}</svg>`;

  const resvg = new Resvg(svg, {
    fitTo: {
      mode: "width",
      value: safeWidth,
    },
    font: {
      fontFiles: Array.from(loadedFontFiles),
      loadSystemFonts: input.loadSystemFonts ?? true,
      defaultFontFamily: "sans-serif",
    },
  });

  const rendered = resvg.render();
  return Buffer.from(rendered.asPng());
}
