import {
  defaultMeasureTextWidth,
  layoutTextWithOverflow,
  type BoundingBoxAnchor,
  type MeasuredLine,
  type OverflowLayoutResult,
  type OverflowLayoutStyles,
  type TextWidthMeasurer,
} from "@/lib/rendering/overflow";

export type TextLayoutStyles = OverflowLayoutStyles;
export type TextMeasurementResult = OverflowLayoutResult;
export type { BoundingBoxAnchor, MeasuredLine, TextWidthMeasurer };

export { defaultMeasureTextWidth };

/**
 * Shared deterministic text measurement and layout engine (Principle V).
 *
 * Delegates directly to `layoutTextWithOverflow` in `src/lib/rendering/overflow.ts`
 * so frontend and backend share a single, non-duplicated implementation satisfying
 * `(text, width, height, styles) -> { finalFontSize, lines[] }` across all 5 overflow modes.
 */
export function measureAndLayoutText(
  text: string,
  width: number,
  height: number,
  styles: TextLayoutStyles,
  measureTextWidth: TextWidthMeasurer = defaultMeasureTextWidth,
): TextMeasurementResult {
  return layoutTextWithOverflow(text, width, height, styles, measureTextWidth);
}
