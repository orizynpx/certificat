/**
 * Compact display helper for very large in-memory datasets.
 * Exact counts are shown up to 9,999; larger datasets render as "9999+" so
 * row-count badges stay compact without changing the actual data.
 */
export const MAX_EXACT_ROW_COUNT_DISPLAY = 9999;

export function formatDisplayRowCount(rowCount: number): string {
  if (!Number.isFinite(rowCount) || rowCount <= 0) return "0";
  const normalized = Math.floor(rowCount);
  if (normalized > MAX_EXACT_ROW_COUNT_DISPLAY) {
    return `${MAX_EXACT_ROW_COUNT_DISPLAY}+`;
  }
  return String(normalized);
}
