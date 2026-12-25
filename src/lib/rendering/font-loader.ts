import {
  defaultMeasureTextWidth,
  layoutTextWithOverflow,
  type OverflowLayoutResult,
  type OverflowLayoutStyles,
  type TextWidthMeasurer,
} from "@/lib/rendering/overflow";

/**
 * Shared isomorphic font loading, validation, glyph-coverage checking, and
 * text measurement engine with per-element fallback behavior (Principle V, FR-041–FR-042, FR-057, T026).
 *
 * Works identically in browser and Node.js so preview and export use the exact same
 * font bytes and width metrics. When a custom font is unavailable, corrupt, or lacks
 * required glyphs for a text element, falls back to the next font in the chain or
 * built-in default for that element ONLY, preserving layout and never dropping text.
 */

export type CustomFontFormat = "ttf" | "woff2";

export type FontFallbackReason =
  | "not_found"
  | "load_failed"
  | "corrupt_font"
  | "missing_glyphs";

export interface BuiltInWebFont {
  family: string;
  category: "sans-serif" | "serif" | "monospace";
  widthScale: number;
  fallbackChain: readonly string[];
}

export const DEFAULT_FALLBACK_FONT_FAMILY = "Inter";

export const BUILT_IN_WEB_FONTS: readonly BuiltInWebFont[] = [
  {
    family: "Inter",
    category: "sans-serif",
    widthScale: 1.0,
    fallbackChain: ["sans-serif"],
  },
  {
    family: "Geist",
    category: "sans-serif",
    widthScale: 0.99,
    fallbackChain: ["Inter", "sans-serif"],
  },
  {
    family: "Georgia",
    category: "serif",
    widthScale: 1.04,
    fallbackChain: ["serif"],
  },
  {
    family: "Merriweather",
    category: "serif",
    widthScale: 1.07,
    fallbackChain: ["Georgia", "serif"],
  },
  {
    family: "Playfair Display",
    category: "serif",
    widthScale: 1.01,
    fallbackChain: ["Georgia", "serif"],
  },
  {
    family: "JetBrains Mono",
    category: "monospace",
    widthScale: 1.12,
    fallbackChain: ["monospace"],
  },
  {
    family: "sans-serif",
    category: "sans-serif",
    widthScale: 1.0,
    fallbackChain: [],
  },
  {
    family: "serif",
    category: "serif",
    widthScale: 1.03,
    fallbackChain: [],
  },
  {
    family: "monospace",
    category: "monospace",
    widthScale: 1.12,
    fallbackChain: [],
  },
] as const;

const BUILT_IN_BY_LOWER = new Map<string, BuiltInWebFont>(
  BUILT_IN_WEB_FONTS.map((f) => [f.family.toLowerCase(), f]),
);

export const MAX_CUSTOM_FONT_BYTES = 15 * 1024 * 1024; // 15 MB
export const ALLOWED_FONT_EXTENSIONS = new Set([".ttf", ".woff2"]);

export interface TrueTypeMetrics {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  numberOfHMetrics: number;
  advanceWidths: Uint16Array;
  lookupGlyphId: (codePoint: number) => number;
}

export interface FontValidationResult {
  valid: boolean;
  format: CustomFontFormat | null;
  error?: string;
  metrics?: TrueTypeMetrics;
}

export interface LoadedFontResource {
  family: string;
  source: "custom" | "builtin";
  format: CustomFontFormat | "builtin";
  bytes: Uint8Array | null;
  metrics: TrueTypeMetrics | null;
  widthScale: number;
}

export interface CustomFontByteResult {
  family?: string;
  bytes: Uint8Array;
  format: CustomFontFormat;
  cacheKey?: string;
}

export type CustomFontByteLoader = (
  family: string,
) => Promise<CustomFontByteResult | null>;

export interface ResolveFontOptions {
  requestedFamily?: string;
  text: string;
  fallbackChain?: readonly string[];
  loadCustomFontBytes?: CustomFontByteLoader;
}

export interface ResolvedFontForElement {
  requestedFamily: string;
  resolvedFamily: string;
  source: "custom" | "builtin";
  format: CustomFontFormat | "builtin";
  usedFallback: boolean;
  fallbackReason: FontFallbackReason | null;
  missingGlyphs: string[];
  bytes: Uint8Array | null;
  measureTextWidth: TextWidthMeasurer;
  cssFontFamily: string;
}

export class FontLoadError extends Error {
  readonly reason: FontFallbackReason;

  constructor(reason: FontFallbackReason, message: string) {
    super(message);
    this.name = "FontLoadError";
    this.reason = reason;
  }
}

interface SfntTableEntry {
  offset: number;
  length: number;
}

const parsedFontCache = new Map<string, LoadedFontResource>();
const MAX_FONT_CACHE_ENTRIES = 64;

export function clearFontLoaderCache(): void {
  parsedFontCache.clear();
}

export function getBuiltInWebFont(family: string): BuiltInWebFont | null {
  return BUILT_IN_BY_LOWER.get(family.trim().toLowerCase()) ?? null;
}

function readTag(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function parseCmapLookup(
  view: DataView,
  cmapOffset: number,
  cmapLength: number,
): ((codePoint: number) => number) | null {
  if (cmapLength < 4 || cmapOffset + cmapLength > view.byteLength) {
    return null;
  }

  const numTables = view.getUint16(cmapOffset + 2, false);
  if (4 + numTables * 8 > cmapLength) {
    return null;
  }

  let format12Subtable: number | null = null;
  let format4Subtable: number | null = null;

  for (let i = 0; i < numTables; i += 1) {
    const recOffset = cmapOffset + 4 + i * 8;
    const platformId = view.getUint16(recOffset, false);
    const encodingId = view.getUint16(recOffset + 2, false);
    const subRelOffset = view.getUint32(recOffset + 4, false);
    const subOffset = cmapOffset + subRelOffset;

    if (subOffset + 2 > view.byteLength) continue;
    const format = view.getUint16(subOffset, false);

    const isUnicodeFull =
      format === 12 &&
      ((platformId === 3 && encodingId === 10) ||
        (platformId === 0 && encodingId >= 4));
    const isUnicodeBmp =
      format === 4 &&
      ((platformId === 3 && encodingId === 1) || platformId === 0);

    if (isUnicodeFull && format12Subtable === null) {
      format12Subtable = subOffset;
    } else if (isUnicodeBmp && format4Subtable === null) {
      format4Subtable = subOffset;
    }
  }

  // Parse format 12 (full Unicode repertoire)
  if (format12Subtable !== null && format12Subtable + 16 <= view.byteLength) {
    const numGroups = view.getUint32(format12Subtable + 12, false);
    const groupsStart = format12Subtable + 16;
    if (groupsStart + numGroups * 12 <= view.byteLength) {
      const starts = new Uint32Array(numGroups);
      const ends = new Uint32Array(numGroups);
      const glyphStarts = new Uint32Array(numGroups);

      for (let g = 0; g < numGroups; g += 1) {
        const off = groupsStart + g * 12;
        starts[g] = view.getUint32(off, false);
        ends[g] = view.getUint32(off + 4, false);
        glyphStarts[g] = view.getUint32(off + 8, false);
      }

      return (codePoint: number): number => {
        let low = 0;
        let high = numGroups - 1;
        while (low <= high) {
          const mid = (low + high) >>> 1;
          if (codePoint < starts[mid]) {
            high = mid - 1;
          } else if (codePoint > ends[mid]) {
            low = mid + 1;
          } else {
            return glyphStarts[mid] + (codePoint - starts[mid]);
          }
        }
        return 0;
      };
    }
  }

  // Parse format 4 (BMP Unicode)
  if (format4Subtable !== null && format4Subtable + 14 <= view.byteLength) {
    const segCountX2 = view.getUint16(format4Subtable + 6, false);
    const segCount = segCountX2 / 2;
    const endCodeOffset = format4Subtable + 14;
    const startCodeOffset = endCodeOffset + segCountX2 + 2;
    const idDeltaOffset = startCodeOffset + segCountX2;
    const idRangeOffsetStart = idDeltaOffset + segCountX2;

    if (
      segCount >= 1 &&
      idRangeOffsetStart + segCountX2 <= view.byteLength
    ) {
      const endCodes = new Uint16Array(segCount);
      const startCodes = new Uint16Array(segCount);
      const idDeltas = new Int16Array(segCount);
      const idRangeOffsets = new Uint16Array(segCount);

      for (let s = 0; s < segCount; s += 1) {
        endCodes[s] = view.getUint16(endCodeOffset + s * 2, false);
        startCodes[s] = view.getUint16(startCodeOffset + s * 2, false);
        idDeltas[s] = view.getInt16(idDeltaOffset + s * 2, false);
        idRangeOffsets[s] = view.getUint16(idRangeOffsetStart + s * 2, false);
      }

      return (codePoint: number): number => {
        if (codePoint > 0xffff) return 0;

        let low = 0;
        let high = segCount - 1;
        while (low <= high) {
          const mid = (low + high) >>> 1;
          if (codePoint > endCodes[mid]) {
            low = mid + 1;
          } else if (codePoint < startCodes[mid]) {
            high = mid - 1;
          } else {
            const rangeOffset = idRangeOffsets[mid];
            if (rangeOffset === 0) {
              return (codePoint + idDeltas[mid]) & 0xffff;
            }
            const glyphAddr =
              idRangeOffsetStart +
              mid * 2 +
              rangeOffset +
              (codePoint - startCodes[mid]) * 2;
            if (glyphAddr + 2 > view.byteLength) return 0;
            const rawGlyph = view.getUint16(glyphAddr, false);
            if (rawGlyph === 0) return 0;
            return (rawGlyph + idDeltas[mid]) & 0xffff;
          }
        }
        return 0;
      };
    }
  }

  return null;
}

/**
 * Parses core TrueType SFNT tables (`head`, `hhea`, `maxp`, `cmap`, `hmtx`)
 * for exact cross-environment width measurement and glyph coverage detection.
 */
export function parseTrueTypeMetrics(bytes: Uint8Array): TrueTypeMetrics | null {
  if (bytes.byteLength < 12) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sfntVersion = view.getUint32(0, false);

  // Standard TrueType (0x00010000) or Apple TrueType ('true' = 0x74727565)
  if (sfntVersion !== 0x00010000 && sfntVersion !== 0x74727565) {
    return null;
  }

  const numTables = view.getUint16(4, false);
  if (numTables === 0 || 12 + numTables * 16 > bytes.byteLength) {
    return null;
  }

  const tables = new Map<string, SfntTableEntry>();
  for (let i = 0; i < numTables; i += 1) {
    const rec = 12 + i * 16;
    const tag = readTag(view, rec);
    const offset = view.getUint32(rec + 8, false);
    const length = view.getUint32(rec + 12, false);
    if (offset + length > bytes.byteLength) {
      return null;
    }
    tables.set(tag, { offset, length });
  }

  const head = tables.get("head");
  const hhea = tables.get("hhea");
  const maxp = tables.get("maxp");
  const cmap = tables.get("cmap");
  const hmtx = tables.get("hmtx");

  if (!head || !hhea || !maxp || !cmap || !hmtx) {
    return null;
  }

  if (head.length < 54 || hhea.length < 36 || maxp.length < 6) {
    return null;
  }

  const unitsPerEm = view.getUint16(head.offset + 18, false);
  const ascender = view.getInt16(hhea.offset + 4, false);
  const descender = view.getInt16(hhea.offset + 6, false);
  const numberOfHMetrics = view.getUint16(hhea.offset + 34, false);

  if (
    unitsPerEm === 0 ||
    numberOfHMetrics === 0 ||
    hmtx.length < numberOfHMetrics * 4
  ) {
    return null;
  }

  const lookupGlyphId = parseCmapLookup(view, cmap.offset, cmap.length);
  if (!lookupGlyphId) {
    return null;
  }

  const advanceWidths = new Uint16Array(numberOfHMetrics);
  for (let i = 0; i < numberOfHMetrics; i += 1) {
    advanceWidths[i] = view.getUint16(hmtx.offset + i * 4, false);
  }

  return {
    unitsPerEm,
    ascender,
    descender,
    numberOfHMetrics,
    advanceWidths,
    lookupGlyphId,
  };
}

/**
 * Validates binary magic bytes and header structure of a `.ttf` or `.woff2` font file
 * per FR-041 and FR-042. Rejects unsupported or corrupt files with a clear message.
 */
export function validateFontBuffer(
  bytes: Uint8Array,
  expectedFormat?: CustomFontFormat,
): FontValidationResult {
  if (bytes.byteLength === 0) {
    return {
      valid: false,
      format: null,
      error: "Font file is empty.",
    };
  }

  if (bytes.byteLength > MAX_CUSTOM_FONT_BYTES) {
    return {
      valid: false,
      format: null,
      error: "Font file exceeds the 15 MB maximum upload size.",
    };
  }

  if (bytes.byteLength < 12) {
    return {
      valid: false,
      format: null,
      error: "Corrupt or truncated font file.",
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, false);

  // WOFF2 magic: 'wOF2' = 0x774F4632 (minimum 48-byte WOFF2 header)
  if (magic === 0x774f4632) {
    if (expectedFormat && expectedFormat !== "woff2") {
      return {
        valid: false,
        format: null,
        error: "File extension does not match its WOFF2 binary header.",
      };
    }
    if (bytes.byteLength < 48) {
      return {
        valid: false,
        format: null,
        error: "Corrupt or truncated WOFF2 font header.",
      };
    }
    const declaredLength = view.getUint32(8, false);
    const numTables = view.getUint16(12, false);
    if (numTables === 0 || declaredLength > bytes.byteLength) {
      return {
        valid: false,
        format: null,
        error: "Invalid WOFF2 font structure.",
      };
    }
    return {
      valid: true,
      format: "woff2",
    };
  }

  // TrueType SFNT magic: 0x00010000 or 'true' (0x74727565)
  if (magic === 0x00010000 || magic === 0x74727565) {
    if (expectedFormat && expectedFormat !== "ttf") {
      return {
        valid: false,
        format: null,
        error: "File extension does not match its TrueType (.ttf) binary header.",
      };
    }
    const metrics = parseTrueTypeMetrics(bytes);
    if (!metrics) {
      return {
        valid: false,
        format: null,
        error:
          "Corrupt or incomplete TrueType (.ttf) font file (missing required SFNT tables).",
      };
    }
    return {
      valid: true,
      format: "ttf",
      metrics,
    };
  }

  return {
    valid: false,
    format: null,
    error: "Unsupported or invalid font file. Only valid .ttf and .woff2 fonts are accepted.",
  };
}

/**
 * Checks whether a parsed TrueType font contains glyphs for every visible character
 * in `text`. Returns any characters that map to glyph ID 0 (`.notdef`).
 */
export function findMissingGlyphs(
  metrics: TrueTypeMetrics,
  text: string,
): string[] {
  const missing: string[] = [];
  const seen = new Set<string>();

  for (const ch of text) {
    if (ch === "\n" || ch === "\r" || ch === "\t" || ch === " ") {
      continue;
    }
    if (seen.has(ch)) continue;
    seen.add(ch);

    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (metrics.lookupGlyphId(cp) === 0) {
      missing.push(ch);
    }
  }

  return missing;
}

/**
 * Creates a deterministic `TextWidthMeasurer` backed by either parsed TrueType
 * `hmtx` advance widths or a built-in web font's deterministic width scale.
 */
export function createFontMeasurer(
  resource: LoadedFontResource,
): TextWidthMeasurer {
  if (resource.metrics) {
    const { unitsPerEm, numberOfHMetrics, advanceWidths, lookupGlyphId } =
      resource.metrics;
    const fallbackAdvance = advanceWidths[numberOfHMetrics - 1] ?? unitsPerEm * 0.5;

    return (
      text: string,
      fontSizePx: number,
      styles: OverflowLayoutStyles,
    ): number => {
      if (!text) return 0;
      const letterSpacing = styles.letterSpacing ?? 0;
      let totalUnits = 0;
      let charCount = 0;

      for (const ch of text) {
        const cp = ch.codePointAt(0);
        if (cp === undefined) continue;
        const glyphId = lookupGlyphId(cp);
        const advance =
          glyphId < numberOfHMetrics
            ? advanceWidths[glyphId]
            : fallbackAdvance;
        totalUnits += advance;
        charCount += 1;
      }

      const baseWidth = (totalUnits / unitsPerEm) * fontSizePx;
      return baseWidth + Math.max(0, charCount - 1) * letterSpacing;
    };
  }

  const scale = resource.widthScale;
  return (
    text: string,
    fontSizePx: number,
    styles: OverflowLayoutStyles,
  ): number => {
    const letterSpacing = styles.letterSpacing ?? 0;
    const unspaced = defaultMeasureTextWidth(text, fontSizePx, {
      ...styles,
      letterSpacing: 0,
    });
    const charCount = Array.from(text).length;
    return unspaced * scale + Math.max(0, charCount - 1) * letterSpacing;
  };
}

/**
 * Validates and loads a custom font from raw bytes, caching parsed metrics when `cacheKey` is supplied.
 */
export function loadFontFromBytes(
  family: string,
  bytes: Uint8Array,
  expectedFormat?: CustomFontFormat,
  cacheKey?: string,
): LoadedFontResource {
  if (cacheKey) {
    const cached = parsedFontCache.get(cacheKey);
    if (cached) return cached;
  }

  const validation = validateFontBuffer(bytes, expectedFormat);
  if (!validation.valid || !validation.format) {
    throw new FontLoadError(
      "corrupt_font",
      validation.error ?? `Font "${family}" could not be parsed.`,
    );
  }

  const resource: LoadedFontResource = {
    family,
    source: "custom",
    format: validation.format,
    bytes,
    metrics: validation.metrics ?? null,
    widthScale: 1.0,
  };

  if (cacheKey) {
    if (parsedFontCache.size >= MAX_FONT_CACHE_ENTRIES) {
      const oldestKey = parsedFontCache.keys().next().value;
      if (oldestKey !== undefined) {
        parsedFontCache.delete(oldestKey);
      }
    }
    parsedFontCache.set(cacheKey, resource);
  }

  return resource;
}

function buildBuiltInResource(family: string): LoadedFontResource {
  const builtIn =
    getBuiltInWebFont(family) ??
    getBuiltInWebFont(DEFAULT_FALLBACK_FONT_FAMILY)!;
  return {
    family: builtIn.family,
    source: "builtin",
    format: "builtin",
    bytes: null,
    metrics: null,
    widthScale: builtIn.widthScale,
  };
}

function formatCssFontFamily(family: string, fallbackChain: readonly string[]): string {
  const quoteIfNeeded = (name: string) =>
    name === "sans-serif" || name === "serif" || name === "monospace"
      ? name
      : `"${name.replaceAll('"', '\\"')}"`;

  const unique = Array.from(
    new Set([family, ...fallbackChain, "sans-serif"].filter(Boolean)),
  );
  return unique.map(quoteIfNeeded).join(", ");
}

/**
 * Resolves the font for a single text element with per-element fallback behavior (FR-057):
 * - Tries the requested font (custom font via `loadCustomFontBytes` or built-in web font).
 * - If a custom font fails to load, is corrupt, or lacks glyphs required by `text`,
 *   falls back to the next available font in `fallbackChain` or the built-in default
 *   (`Inter`), preserving layout and NEVER omitting or dropping text.
 */
export async function resolveFontWithFallback(
  options: ResolveFontOptions,
): Promise<ResolvedFontForElement> {
  const requestedFamily =
    options.requestedFamily?.trim() || DEFAULT_FALLBACK_FONT_FAMILY;

  const builtInRequested = getBuiltInWebFont(requestedFamily);
  const defaultFallbacks = builtInRequested
    ? builtInRequested.fallbackChain
    : [DEFAULT_FALLBACK_FONT_FAMILY, "sans-serif"];

  const candidateChain = Array.from(
    new Set([
      requestedFamily,
      ...(options.fallbackChain ?? []),
      ...defaultFallbacks,
      DEFAULT_FALLBACK_FONT_FAMILY,
      "sans-serif",
    ]),
  );

  let firstFailureReason: FontFallbackReason | null = null;
  let firstMissingGlyphs: string[] = [];

  for (let i = 0; i < candidateChain.length; i += 1) {
    const candidate = candidateChain[i];
    const isPrimary = i === 0;

    // 1. Prefer user-uploaded custom font bytes when available, then fall back to built-in web fonts
    const builtIn = getBuiltInWebFont(candidate);

    if (options.loadCustomFontBytes) {
      let loadedBytes: CustomFontByteResult | null = null;
      try {
        loadedBytes = await options.loadCustomFontBytes(candidate);
      } catch {
        if (isPrimary && !firstFailureReason) {
          firstFailureReason = "load_failed";
        }
        if (!builtIn) continue;
      }

      if (loadedBytes) {
        let resource: LoadedFontResource | null = null;
        try {
          resource = loadFontFromBytes(
            loadedBytes.family ?? candidate,
            loadedBytes.bytes,
            loadedBytes.format,
            loadedBytes.cacheKey,
          );
        } catch (err) {
          if (isPrimary && !firstFailureReason) {
            firstFailureReason =
              err instanceof FontLoadError ? err.reason : "corrupt_font";
          }
          if (!builtIn) continue;
        }

        if (resource) {
          // Check glyph coverage for TrueType fonts (FR-057)
          let hasMissingGlyphs = false;
          if (resource.metrics) {
            const missing = findMissingGlyphs(resource.metrics, options.text);
            if (missing.length > 0) {
              hasMissingGlyphs = true;
              if (isPrimary && !firstFailureReason) {
                firstFailureReason = "missing_glyphs";
                firstMissingGlyphs = missing;
              }
            }
          }

          if (!hasMissingGlyphs) {
            return {
              requestedFamily,
              resolvedFamily: resource.family,
              source: "custom",
              format: resource.format,
              usedFallback: !isPrimary,
              fallbackReason: isPrimary ? null : firstFailureReason,
              missingGlyphs: firstMissingGlyphs,
              bytes: resource.bytes,
              measureTextWidth: createFontMeasurer(resource),
              cssFontFamily: formatCssFontFamily(
                resource.family,
                candidateChain.slice(i + 1),
              ),
            };
          }
          if (!builtIn) continue;
        }
      } else if (!builtIn) {
        if (isPrimary && !firstFailureReason) {
          firstFailureReason = "not_found";
        }
        continue;
      }
    }

    if (builtIn) {
      const resource = buildBuiltInResource(builtIn.family);
      return {
        requestedFamily,
        resolvedFamily: resource.family,
        source: "builtin",
        format: "builtin",
        usedFallback: !isPrimary,
        fallbackReason: isPrimary ? null : (firstFailureReason ?? "not_found"),
        missingGlyphs: firstMissingGlyphs,
        bytes: null,
        measureTextWidth: createFontMeasurer(resource),
        cssFontFamily: formatCssFontFamily(resource.family, builtIn.fallbackChain),
      };
    }

    if (isPrimary && !firstFailureReason) {
      firstFailureReason = "not_found";
    }
  }

  // Ultimate guaranteed fallback — never drops text or throws
  const fallbackResource = buildBuiltInResource(DEFAULT_FALLBACK_FONT_FAMILY);
  return {
    requestedFamily,
    resolvedFamily: fallbackResource.family,
    source: "builtin",
    format: "builtin",
    usedFallback: requestedFamily.toLowerCase() !== fallbackResource.family.toLowerCase(),
    fallbackReason: firstFailureReason ?? "not_found",
    missingGlyphs: firstMissingGlyphs,
    bytes: null,
    measureTextWidth: createFontMeasurer(fallbackResource),
    cssFontFamily: formatCssFontFamily(fallbackResource.family, ["sans-serif"]),
  };
}

/**
 * Shared text measurement helper combining font resolution + fallback (T026)
 * with the 5 overflow modes & center/middle bounding-box anchoring (T027).
 * Guarantees identical layout between preview and export without ever dropping text.
 */
export async function measureTextWithFontFallback(
  text: string,
  width: number,
  height: number,
  styles: OverflowLayoutStyles,
  options: Omit<ResolveFontOptions, "requestedFamily" | "text"> = {},
): Promise<{ layout: OverflowLayoutResult; font: ResolvedFontForElement }> {
  const font = await resolveFontWithFallback({
    requestedFamily: styles.fontFamily,
    text,
    fallbackChain: options.fallbackChain,
    loadCustomFontBytes: options.loadCustomFontBytes,
  });

  const layout = layoutTextWithOverflow(
    text,
    width,
    height,
    {
      ...styles,
      fontFamily: font.resolvedFamily,
    },
    font.measureTextWidth,
  );

  return { layout, font };
}
