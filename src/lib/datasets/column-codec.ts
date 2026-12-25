/**
 * Single-column textarea codec per `specs/002-editor-revamp/data-model.md` (T030).
 *
 * - Ordinary values (including commas, tabs, and pipes) are emitted one per line.
 * - Values containing newlines (`\n` / `\r`) or double quotes (`"`) are wrapped
 *   in double quotes with internal quotes doubled (`"` -> `""`).
 * - A trailing empty-string cell at the end of a column is encoded as `""` so
 *   round-tripping preserves the row count, while an unquoted final trailing
 *   newline typed in a textarea is ignored (does not create a phantom row).
 * - Internal blank lines decode to empty-string (`""`) cells so row alignment
 *   is never silently shifted.
 */

export interface DecodedColumnResult {
  values: string[];
  error?: string;
}

export function encodeColumn(values: readonly string[]): string {
  if (values.length === 0) return "";

  return values
    .map((raw, index) => {
      const normalized = raw.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
      const isTrailingEmpty =
        normalized === "" && index === values.length - 1;
      const needsQuotes =
        isTrailingEmpty ||
        normalized.includes("\n") ||
        normalized.includes('"');

      if (!needsQuotes) {
        return normalized;
      }

      return `"${normalized.replaceAll('"', '""')}"`;
    })
    .join("\n");
}

export function decodeColumn(text: string): DecodedColumnResult {
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  if (normalized.length === 0) {
    return { values: [] };
  }

  const values: string[] = [];
  let i = 0;
  let lineNumber = 1;

  while (i < normalized.length) {
    // Ignore a single final trailing newline after completing a previous row
    if (i === normalized.length - 1 && normalized[i] === "\n") {
      if (values.length === 0) {
        // Text containing only a single newline represents empty column
        return { values: [] };
      }
      break;
    }

    if (normalized[i] === '"') {
      const startLine = lineNumber;
      i += 1; // consume opening quote
      let cell = "";
      let closed = false;

      while (i < normalized.length) {
        const ch = normalized[i];
        if (ch === '"') {
          if (normalized[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          closed = true;
          i += 1; // consume closing quote
          break;
        }
        if (ch === "\n") {
          lineNumber += 1;
        }
        cell += ch;
        i += 1;
      }

      if (!closed) {
        return {
          values: [],
          error: `Unclosed quotation mark starting on line ${startLine}.`,
        };
      }

      // Skip optional spaces/tabs before line break; reject stray characters after closing quote
      while (i < normalized.length && (normalized[i] === " " || normalized[i] === "\t")) {
        i += 1;
      }
      if (i < normalized.length && normalized[i] !== "\n") {
        return {
          values: [],
          error: `Unexpected character after closing quote on line ${lineNumber}.`,
        };
      }

      values.push(cell);

      if (i < normalized.length && normalized[i] === "\n") {
        i += 1;
        lineNumber += 1;
      }
      continue;
    }

    // Unquoted cell: read literally until newline or EOF (commas/tabs/pipes remain literal)
    const nextNewline = normalized.indexOf("\n", i);
    if (nextNewline === -1) {
      values.push(normalized.slice(i));
      break;
    }

    values.push(normalized.slice(i, nextNewline));
    i = nextNewline + 1;
    lineNumber += 1;
  }

  return { values };
}
