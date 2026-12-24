import type {
  TextHorizontalAlign,
  TextOverflowBehaviorConfig,
  TextOverflowMode,
  TextVerticalAlign,
} from "@/db/schema";

/**
 * Canonical text overflow and bounding-box anchoring engine (Principle V, FR-043–FR-045, T027).
 *
 * Supports EXACTLY the five constitutional overflow modes:
 * - `shrink_to_fit`: keeps text on a single line, shrinking toward `minFontSizePx`.
 * - `wrap`: wraps at fixed `fontSizePx` up to configured `maxLines`.
 * - `wrap_then_shrink`: wraps up to `maxLines` / box height, then shrinks toward `minFontSizePx`.
 * - `truncate`: cuts overflowing text with an ellipsis (`…`).
 * - `overflow`: renders at fixed `fontSizePx`, allowing text to extend past the box.
 *
 * When horizontal alignment is `center` and vertical alignment is `middle`,
 * text is anchored symmetrically from the exact center of the bounding box `(width / 2, height / 2)`.
 */

export const SUPPORTED_OVERFLOW_MODES: readonly TextOverflowMode[] = [
  "shrink_to_fit",
  "wrap",
  "wrap_then_shrink",
  "truncate",
  "overflow",
] as const;

export const DEFAULT_MIN_FONT_SIZE_PX = 8;
export const DEFAULT_LINE_HEIGHT = 1.2;
export const DEFAULT_OVERFLOW_MODE: TextOverflowMode = "wrap_then_shrink";
const ELLIPSIS = "…";

export interface OverflowLayoutStyles {
  fontFamily?: string;
  fontSizePx: number;
  minFontSizePx?: number;
  maxLines?: number;
  fontWeight?: number | string;
  fontStyle?: "normal" | "italic";
  lineHeight?: number;
  letterSpacing?: number;
  textAlign?: TextHorizontalAlign;
  verticalAlign?: TextVerticalAlign;
  overflowMode?: TextOverflowMode;
  overflow_behavior?: TextOverflowBehaviorConfig;
}

export type TextWidthMeasurer = (
  text: string,
  fontSizePx: number,
  styles: OverflowLayoutStyles,
) => number;

export interface BoundingBoxAnchor {
  anchorX: number;
  anchorY: number;
  horizontal: TextHorizontalAlign;
  vertical: TextVerticalAlign;
  isCenterMiddleAnchored: boolean;
}

export interface MeasuredLine {
  text: string;
  width: number;
  x: number;
  y: number;
}

export interface OverflowLayoutResult {
  finalFontSize: number;
  lines: string[];
  lineHeightPx: number;
  totalHeight: number;
  measuredLines: MeasuredLine[];
  didOverflow: boolean;
  overflowMode: TextOverflowMode;
  anchor: BoundingBoxAnchor;
}

/**
 * Deterministic fallback width estimator used when no font-metric measurer
 * is supplied. Shared identically by frontend and backend.
 */
export function defaultMeasureTextWidth(
  text: string,
  fontSizePx: number,
  styles: OverflowLayoutStyles,
): number {
  if (!text) return 0;
  const weightBoost =
    styles.fontWeight === "bold" ||
    (typeof styles.fontWeight === "number" && styles.fontWeight >= 600)
      ? 1.05
      : 1;
  const letterSpacing = styles.letterSpacing ?? 0;

  let width = 0;
  for (const ch of text) {
    if (ch === " ") {
      width += fontSizePx * 0.28;
    } else if ("ilIjtfr1|!.,:;'\"".includes(ch)) {
      width += fontSizePx * 0.32;
    } else if ("mwMW@%".includes(ch)) {
      width += fontSizePx * 0.82;
    } else {
      width += fontSizePx * 0.56;
    }
  }

  return width * weightBoost + Math.max(0, text.length - 1) * letterSpacing;
}

/**
 * Resolves overflow mode, minimum font size, and optional max line count from either
 * `styles.overflow_behavior` (Constitution Principle V) or legacy flat properties.
 */
export function resolveOverflowConfig(styles: OverflowLayoutStyles): {
  mode: TextOverflowMode;
  minFontSizePx: number;
  maxLines: number | null;
} {
  const requestedMode =
    styles.overflow_behavior?.mode ?? styles.overflowMode ?? DEFAULT_OVERFLOW_MODE;

  const mode: TextOverflowMode = SUPPORTED_OVERFLOW_MODES.includes(requestedMode)
    ? requestedMode
    : DEFAULT_OVERFLOW_MODE;

  const initialFontSize = Math.max(1, styles.fontSizePx);
  const rawMin =
    styles.overflow_behavior?.min_font_size_px ??
    styles.minFontSizePx ??
    DEFAULT_MIN_FONT_SIZE_PX;
  const minFontSizePx = Math.min(initialFontSize, Math.max(1, rawMin));

  const rawMaxLines = styles.overflow_behavior?.max_lines ?? styles.maxLines;
  const maxLines =
    typeof rawMaxLines === "number" &&
    Number.isFinite(rawMaxLines) &&
    rawMaxLines >= 1
      ? Math.floor(rawMaxLines)
      : null;

  return { mode, minFontSizePx, maxLines };
}

/**
 * Computes the bounding-box anchor point for the element's alignment settings.
 * When `textAlign === "center"` and `verticalAlign === "middle"`, the anchor is
 * strictly `(width / 2, height / 2)` per Principle V & FR-043.
 */
export function computeBoundingBoxAnchor(
  width: number,
  height: number,
  textAlign: TextHorizontalAlign = "center",
  verticalAlign: TextVerticalAlign = "middle",
): BoundingBoxAnchor {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);

  const anchorX =
    textAlign === "left"
      ? 0
      : textAlign === "right"
        ? safeWidth
        : safeWidth / 2;

  const anchorY =
    verticalAlign === "top"
      ? 0
      : verticalAlign === "bottom"
        ? safeHeight
        : safeHeight / 2;

  return {
    anchorX,
    anchorY,
    horizontal: textAlign,
    vertical: verticalAlign,
    isCenterMiddleAnchored: textAlign === "center" && verticalAlign === "middle",
  };
}

function wrapParagraph(
  paragraph: string,
  maxWidth: number,
  fontSizePx: number,
  styles: OverflowLayoutStyles,
  measure: TextWidthMeasurer,
): string[] {
  if (!paragraph) return [""];
  const words = paragraph.split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let current = "";

  const pushOversizedWord = (word: string) => {
    let chunk = "";
    for (const char of word) {
      const candidate = chunk + char;
      if (chunk.length > 0 && measure(candidate, fontSizePx, styles) > maxWidth) {
        lines.push(chunk);
        chunk = char;
      } else {
        chunk = candidate;
      }
    }
    if (chunk) {
      current = chunk;
    }
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate, fontSizePx, styles) <= maxWidth) {
      current = candidate;
    } else if (!current) {
      pushOversizedWord(word);
    } else {
      lines.push(current);
      current = "";
      if (measure(word, fontSizePx, styles) <= maxWidth) {
        current = word;
      } else {
        pushOversizedWord(word);
      }
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines.length > 0 ? lines : [""];
}

function wrapText(
  text: string,
  maxWidth: number,
  fontSizePx: number,
  styles: OverflowLayoutStyles,
  measure: TextWidthMeasurer,
): string[] {
  const paragraphs = text.replace(/\r\n/g, "\n").split("\n");
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    lines.push(...wrapParagraph(paragraph, maxWidth, fontSizePx, styles, measure));
  }
  return lines;
}

function truncateLine(
  line: string,
  maxWidth: number,
  fontSizePx: number,
  styles: OverflowLayoutStyles,
  measure: TextWidthMeasurer,
): string {
  if (measure(line, fontSizePx, styles) <= maxWidth) {
    return line;
  }

  const ellipsisWidth = measure(ELLIPSIS, fontSizePx, styles);
  if (ellipsisWidth > maxWidth) {
    return "";
  }

  let low = 0;
  let high = line.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${line.slice(0, mid).trimEnd()}${ELLIPSIS}`;
    if (measure(candidate, fontSizePx, styles) <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  return `${line.slice(0, low).trimEnd()}${ELLIPSIS}`;
}

/**
 * Computes per-line anchor coordinates `(x, y)` inside the element bounding box.
 * In `center`/`middle` mode, lines are positioned symmetrically around `anchorY = height / 2`
 * and horizontally centered at `anchorX = width / 2`.
 */
export function computeAnchoredLinePositions(
  lines: string[],
  width: number,
  height: number,
  fontSizePx: number,
  lineHeightPx: number,
  styles: OverflowLayoutStyles,
  measure: TextWidthMeasurer,
): { measuredLines: MeasuredLine[]; anchor: BoundingBoxAnchor } {
  const textAlign = styles.textAlign ?? "center";
  const verticalAlign = styles.verticalAlign ?? "middle";
  const anchor = computeBoundingBoxAnchor(
    width,
    height,
    textAlign,
    verticalAlign,
  );
  const totalHeight = lines.length * lineHeightPx;
  const lineCount = lines.length;

  const measuredLines = lines.map((line, idx) => {
    const lineWidth = measure(line, fontSizePx, styles);
    let y: number;

    if (verticalAlign === "top") {
      y = lineHeightPx / 2 + idx * lineHeightPx;
    } else if (verticalAlign === "bottom") {
      y = height - totalHeight + lineHeightPx / 2 + idx * lineHeightPx;
    } else {
      // Exact bounding-box center anchoring: midpoint of all lines === anchor.anchorY === height / 2
      y = anchor.anchorY + (idx - (lineCount - 1) / 2) * lineHeightPx;
    }

    return {
      text: line,
      width: lineWidth,
      x: anchor.anchorX,
      y,
    };
  });

  return { measuredLines, anchor };
}

/**
 * Deterministic layout engine implementing all 5 constitutional overflow modes
 * and bounding-box center anchoring.
 */
export function layoutTextWithOverflow(
  text: string,
  width: number,
  height: number,
  styles: OverflowLayoutStyles,
  measureTextWidth: TextWidthMeasurer = defaultMeasureTextWidth,
): OverflowLayoutResult {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const initialFontSize = Math.max(1, styles.fontSizePx);
  const lineHeightFactor = styles.lineHeight ?? DEFAULT_LINE_HEIGHT;
  const { mode, minFontSizePx, maxLines } = resolveOverflowConfig(styles);

  const normalizedText = text.replace(/\r\n/g, "\n");
  const rawLines = normalizedText.split("\n");

  let finalFontSize = initialFontSize;
  let lines: string[] = rawLines;
  let didOverflow = false;

  if (mode === "overflow") {
    lines = rawLines;
    const maxLineWidth = Math.max(
      0,
      ...lines.map((l) => measureTextWidth(l, finalFontSize, styles)),
    );
    const totalHeight = lines.length * finalFontSize * lineHeightFactor;
    didOverflow = maxLineWidth > safeWidth || totalHeight > safeHeight;
  } else if (mode === "shrink_to_fit") {
    // FR-044 / US5 Scenario 3: stays strictly on ONE line, shrinking toward minFontSizePx.
    const singleLine = normalizedText.replace(/\n+/g, " ").trim();
    const fitsOnOneLine = (size: number) => {
      const lh = size * lineHeightFactor;
      if (lh > safeHeight) return false;
      return measureTextWidth(singleLine, size, styles) <= safeWidth;
    };

    if (!fitsOnOneLine(initialFontSize)) {
      let low = minFontSizePx;
      let high = initialFontSize;
      while (high - low > 0.25) {
        const mid = (low + high) / 2;
        if (fitsOnOneLine(mid)) {
          low = mid;
        } else {
          high = mid;
        }
      }
      finalFontSize = Math.round(low * 4) / 4;
      didOverflow = !fitsOnOneLine(finalFontSize);
    }

    lines = [singleLine];
  } else if (mode === "wrap") {
    // FR-044 / US5 Scenario 4: wraps at fixed fontSizePx up to configured maxLines.
    const wrapped = wrapText(
      normalizedText,
      safeWidth,
      finalFontSize,
      styles,
      measureTextWidth,
    );
    const exceededMaxLines = maxLines !== null && wrapped.length > maxLines;
    lines = exceededMaxLines ? wrapped.slice(0, maxLines) : wrapped;
    const totalHeight = lines.length * finalFontSize * lineHeightFactor;
    didOverflow = exceededMaxLines || totalHeight > safeHeight;
  } else if (mode === "wrap_then_shrink") {
    // FR-044 / US5 Scenario 5: wrap up to maxLines / box height, then shrink toward minFontSizePx.
    const layoutAt = (size: number) => {
      const wrapped = wrapText(
        normalizedText,
        safeWidth,
        size,
        styles,
        measureTextWidth,
      );
      const lh = size * lineHeightFactor;
      const withinLineCap = maxLines === null || wrapped.length <= maxLines;
      const withinHeight = wrapped.length * lh <= safeHeight;
      return {
        wrapped,
        fits: withinLineCap && withinHeight,
      };
    };

    const initial = layoutAt(initialFontSize);
    if (initial.fits) {
      lines = initial.wrapped;
    } else {
      let low = minFontSizePx;
      let high = initialFontSize;
      let bestLines = layoutAt(minFontSizePx).wrapped;

      while (high - low > 0.25) {
        const mid = (low + high) / 2;
        const attempt = layoutAt(mid);
        if (attempt.fits) {
          low = mid;
          bestLines = attempt.wrapped;
        } else {
          high = mid;
        }
      }

      finalFontSize = Math.round(low * 4) / 4;
      const finalAttempt = layoutAt(finalFontSize);
      const candidateLines = finalAttempt.fits ? finalAttempt.wrapped : bestLines;
      lines =
        maxLines !== null && candidateLines.length > maxLines
          ? candidateLines.slice(0, maxLines)
          : candidateLines;
      didOverflow = !finalAttempt.fits;
    }
  } else if (mode === "truncate") {
    // FR-044 / US5 Scenario 6: cut off overflowing text with ellipsis.
    const wrapped = wrapText(
      normalizedText,
      safeWidth,
      finalFontSize,
      styles,
      measureTextWidth,
    );
    const lineHeightPx = finalFontSize * lineHeightFactor;
    const heightLineCap = Math.max(1, Math.floor(safeHeight / lineHeightPx));
    const effectiveLineCap =
      maxLines !== null ? Math.min(maxLines, heightLineCap) : heightLineCap;

    if (wrapped.length > effectiveLineCap) {
      didOverflow = true;
      const kept = wrapped.slice(0, effectiveLineCap);
      const combinedTail = `${kept[effectiveLineCap - 1]} ${wrapped[effectiveLineCap]}`;
      kept[effectiveLineCap - 1] = truncateLine(
        combinedTail,
        safeWidth,
        finalFontSize,
        styles,
        measureTextWidth,
      );
      lines = kept;
    } else {
      lines = wrapped.map((line) => {
        const truncated = truncateLine(
          line,
          safeWidth,
          finalFontSize,
          styles,
          measureTextWidth,
        );
        if (truncated !== line) {
          didOverflow = true;
        }
        return truncated;
      });
    }
  }

  const lineHeightPx = finalFontSize * lineHeightFactor;
  const totalHeight = lines.length * lineHeightPx;
  const { measuredLines, anchor } = computeAnchoredLinePositions(
    lines,
    safeWidth,
    safeHeight,
    finalFontSize,
    lineHeightPx,
    styles,
    measureTextWidth,
  );

  return {
    finalFontSize,
    lines,
    lineHeightPx,
    totalHeight,
    measuredLines,
    didOverflow,
    overflowMode: mode,
    anchor,
  };
}
