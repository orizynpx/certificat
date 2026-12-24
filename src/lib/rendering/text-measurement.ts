import type {
  TextHorizontalAlign,
  TextOverflowMode,
  TextVerticalAlign,
} from "@/db/schema";

export interface TextLayoutStyles {
  fontFamily?: string;
  fontSizePx: number;
  minFontSizePx?: number;
  fontWeight?: number | string;
  fontStyle?: "normal" | "italic";
  lineHeight?: number;
  letterSpacing?: number;
  textAlign?: TextHorizontalAlign;
  verticalAlign?: TextVerticalAlign;
  overflowMode?: TextOverflowMode;
}

export type TextWidthMeasurer = (
  text: string,
  fontSizePx: number,
  styles: TextLayoutStyles,
) => number;

export interface MeasuredLine {
  text: string;
  width: number;
  x: number;
  y: number;
}

export interface TextMeasurementResult {
  finalFontSize: number;
  lines: string[];
  lineHeightPx: number;
  totalHeight: number;
  measuredLines: MeasuredLine[];
  didOverflow: boolean;
}

const DEFAULT_MIN_FONT_SIZE_PX = 8;
const DEFAULT_LINE_HEIGHT = 1.2;
const ELLIPSIS = "…";

/**
 * Deterministic fallback width estimator used when no Canvas 2D / font metrics
 * measurer is supplied. Both frontend and backend should pass their font-backed
 * `measureTextWidth` callback for pixel-exact rendering parity (Principle V).
 */
export function defaultMeasureTextWidth(
  text: string,
  fontSizePx: number,
  styles: TextLayoutStyles,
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

function wrapParagraph(
  paragraph: string,
  maxWidth: number,
  fontSizePx: number,
  styles: TextLayoutStyles,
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
  styles: TextLayoutStyles,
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
  styles: TextLayoutStyles,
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

function computeLinePositions(
  lines: string[],
  width: number,
  height: number,
  fontSizePx: number,
  lineHeightPx: number,
  styles: TextLayoutStyles,
  measure: TextWidthMeasurer,
): MeasuredLine[] {
  const textAlign = styles.textAlign ?? "center";
  const verticalAlign = styles.verticalAlign ?? "middle";
  const totalHeight = lines.length * lineHeightPx;

  let startY: number;
  if (verticalAlign === "top") {
    startY = lineHeightPx / 2;
  } else if (verticalAlign === "bottom") {
    startY = height - totalHeight + lineHeightPx / 2;
  } else {
    // Center/middle bounding-box anchoring per Principle V
    startY = (height - totalHeight) / 2 + lineHeightPx / 2;
  }

  return lines.map((line, idx) => {
    const lineWidth = measure(line, fontSizePx, styles);
    let x: number;
    if (textAlign === "left") {
      x = 0;
    } else if (textAlign === "right") {
      x = width;
    } else {
      x = width / 2;
    }

    return {
      text: line,
      width: lineWidth,
      x,
      y: startY + idx * lineHeightPx,
    };
  });
}

/**
 * Shared deterministic text measurement and layout engine (Principle V).
 *
 * Satisfies `(text, width, height, styles) -> { finalFontSize, lines[] }`
 * across all 5 overflow modes:
 * - `shrink_to_fit`
 * - `wrap`
 * - `wrap_then_shrink`
 * - `truncate`
 * - `overflow`
 */
export function measureAndLayoutText(
  text: string,
  width: number,
  height: number,
  styles: TextLayoutStyles,
  measureTextWidth: TextWidthMeasurer = defaultMeasureTextWidth,
): TextMeasurementResult {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const initialFontSize = Math.max(1, styles.fontSizePx);
  const minFontSize = Math.min(
    initialFontSize,
    Math.max(1, styles.minFontSizePx ?? DEFAULT_MIN_FONT_SIZE_PX),
  );
  const lineHeightFactor = styles.lineHeight ?? DEFAULT_LINE_HEIGHT;
  const overflowMode: TextOverflowMode =
    styles.overflowMode ?? "wrap_then_shrink";

  const rawLines = text.replace(/\r\n/g, "\n").split("\n");

  let finalFontSize = initialFontSize;
  let lines: string[] = rawLines;
  let didOverflow = false;

  if (overflowMode === "overflow") {
    lines = rawLines;
    const maxLineWidth = Math.max(
      0,
      ...lines.map((l) => measureTextWidth(l, finalFontSize, styles)),
    );
    const totalHeight = lines.length * finalFontSize * lineHeightFactor;
    didOverflow = maxLineWidth > safeWidth || totalHeight > safeHeight;
  } else if (overflowMode === "wrap") {
    lines = wrapText(text, safeWidth, finalFontSize, styles, measureTextWidth);
    const totalHeight = lines.length * finalFontSize * lineHeightFactor;
    didOverflow = totalHeight > safeHeight;
  } else if (overflowMode === "shrink_to_fit") {
    const fitsAt = (size: number) => {
      const lh = size * lineHeightFactor;
      if (rawLines.length * lh > safeHeight) return false;
      return rawLines.every(
        (line) => measureTextWidth(line, size, styles) <= safeWidth,
      );
    };

    if (!fitsAt(initialFontSize)) {
      let low = minFontSize;
      let high = initialFontSize;
      while (high - low > 0.25) {
        const mid = (low + high) / 2;
        if (fitsAt(mid)) {
          low = mid;
        } else {
          high = mid;
        }
      }
      finalFontSize = Math.round(low * 4) / 4;
      didOverflow = !fitsAt(finalFontSize);
    }
    lines = rawLines;
  } else if (overflowMode === "wrap_then_shrink") {
    const layoutAt = (size: number) => {
      const wrapped = wrapText(text, safeWidth, size, styles, measureTextWidth);
      const lh = size * lineHeightFactor;
      return { wrapped, fits: wrapped.length * lh <= safeHeight };
    };

    const initial = layoutAt(initialFontSize);
    if (initial.fits) {
      lines = initial.wrapped;
    } else {
      let low = minFontSize;
      let high = initialFontSize;
      let bestLines = layoutAt(minFontSize).wrapped;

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
      lines = finalAttempt.fits ? finalAttempt.wrapped : bestLines;
      didOverflow = !finalAttempt.fits;
    }
  } else if (overflowMode === "truncate") {
    const wrapped = wrapText(
      text,
      safeWidth,
      finalFontSize,
      styles,
      measureTextWidth,
    );
    const lineHeightPx = finalFontSize * lineHeightFactor;
    const maxLines = Math.max(1, Math.floor(safeHeight / lineHeightPx));

    if (wrapped.length > maxLines) {
      didOverflow = true;
      const kept = wrapped.slice(0, maxLines);
      kept[maxLines - 1] = truncateLine(
        `${kept[maxLines - 1]} ${wrapped[maxLines]}`,
        safeWidth,
        finalFontSize,
        styles,
        measureTextWidth,
      );
      lines = kept;
    } else {
      lines = wrapped.map((line) =>
        truncateLine(line, safeWidth, finalFontSize, styles, measureTextWidth),
      );
    }
  }

  const lineHeightPx = finalFontSize * lineHeightFactor;
  const totalHeight = lines.length * lineHeightPx;
  const measuredLines = computeLinePositions(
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
  };
}
