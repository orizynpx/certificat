/**
 * Ephemeral in-memory dataset parser for CSV/TXT uploads and pasted text blocks.
 *
 * Implements FR-031, FR-032, FR-033, FR-036, and FR-038:
 * - Zero database persistence (rows live strictly in-memory for the active request/job).
 * - Supports CSV, delimited TXT (comma, tab, pipe), and pasted newline-separated text.
 * - Pasted text with no delimiter is treated as a single-column dataset.
 * - Preserves raw per-row field arrays and 1-based line numbers so the validator
 *   can report exact field-count or delimiter mismatches without silent truncation.
 */

export type DatasetSourceType = "csv" | "txt" | "paste";
export type DatasetDelimiter = "," | "\t" | "|";
export type DelimiterOption = "auto" | "comma" | "tab" | "pipe" | "none";

export interface ParseDatasetOptions {
  source: DatasetSourceType;
  delimiter?: DelimiterOption;
  /**
   * Whether the first non-empty record contains column header names.
   * Defaults to `true` for `csv`/`txt` files and `false` for `paste`.
   */
  hasHeaderRow?: boolean;
}

export interface ParsedDatasetRow {
  /** 0-based index among parsed data rows. */
  rowIndex: number;
  /** 1-based starting line number in the original input text. */
  lineNumber: number;
  /** Raw parsed cell values for this row in column order. */
  rawFields: string[];
  /** Header-keyed values derived from `rawFields` and `headers`. */
  values: Record<string, string>;
}

export interface ParsedDataset {
  source: DatasetSourceType;
  delimiter: DatasetDelimiter | null;
  hasHeaderRow: boolean;
  headers: string[];
  duplicateHeaders: string[];
  emptyHeaderIndices: number[];
  rows: ParsedDatasetRow[];
  ignoredEmptyLineNumbers: number[];
  mixedDelimiterLineNumbers: number[];
}

export class DatasetParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatasetParseError";
  }
}

export interface ParsedTabularRecord {
  lineNumber: number;
  fields: string[];
}

export interface ParsedTabularGrid {
  normalizedText: string;
  delimiter: DatasetDelimiter | null;
  records: ParsedTabularRecord[];
  ignoredEmptyLineNumbers: number[];
  mixedDelimiterLineNumbers: number[];
}

export interface ParseTabularGridOptions {
  delimiter?: DelimiterOption;
  source?: DatasetSourceType;
}

type RawRecord = ParsedTabularRecord;

const CANDIDATE_DELIMITERS: readonly DatasetDelimiter[] = [",", "\t", "|"];
const ALLOWED_DATASET_EXTENSIONS = new Set([".csv", ".txt"]);

function mapExplicitDelimiter(
  option: DelimiterOption,
): DatasetDelimiter | null | "auto" {
  switch (option) {
    case "comma":
      return ",";
    case "tab":
      return "\t";
    case "pipe":
      return "|";
    case "none":
      return null;
    case "auto":
    default:
      return "auto";
  }
}

function normalizeNewlines(input: string): string {
  const withoutBom = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  return withoutBom.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
}

/**
 * Counts occurrences of a delimiter character on a single line outside double quotes.
 */
function countUnquotedDelimiter(line: string, delimiter: DatasetDelimiter): number {
  let inQuotes = false;
  let count = 0;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delimiter) {
      count += 1;
    }
  }

  return count;
}

/**
 * Auto-detects the delimiter among comma, tab, and pipe.
 * Returns `null` when no supported delimiter is present (single-column mode).
 */
export function detectDatasetDelimiter(
  normalizedText: string,
  source: DatasetSourceType,
): DatasetDelimiter | null {
  if (source === "csv") {
    return ",";
  }

  const nonEmptyLines = normalizedText
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .slice(0, 50);

  if (nonEmptyLines.length === 0) {
    return null;
  }

  let bestDelimiter: DatasetDelimiter | null = null;
  let bestScore = 0;

  for (const candidate of CANDIDATE_DELIMITERS) {
    const counts = nonEmptyLines.map((line) =>
      countUnquotedDelimiter(line, candidate),
    );
    const linesWithDelimiter = counts.filter((c) => c > 0).length;
    if (linesWithDelimiter === 0) continue;

    const firstCount = counts[0] ?? 0;
    const consistentLines =
      firstCount > 0
        ? counts.filter((c) => c === firstCount).length
        : counts.filter((c) => c > 0).length;
    const totalOccurrences = counts.reduce((sum, c) => sum + c, 0);

    // Prefer delimiters that appear consistently across lines.
    const score =
      consistentLines * 1000 + linesWithDelimiter * 100 + totalOccurrences;
    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = candidate;
    }
  }

  return bestDelimiter;
}

/**
 * RFC-4180-compatible delimited record parser supporting quoted fields,
 * escaped quotes (`""`), embedded newlines inside quotes, and blank line tracking.
 */
function parseDelimitedRecords(
  normalizedText: string,
  delimiter: DatasetDelimiter,
): { records: RawRecord[]; ignoredEmptyLineNumbers: number[] } {
  const records: RawRecord[] = [];
  const ignoredEmptyLineNumbers: number[] = [];

  let currentFields: string[] = [];
  let currentValue = "";
  let inQuotes = false;
  let fieldWasQuoted = false;
  let currentLine = 1;
  let recordStartLine = 1;
  let quoteStartLine = 1;
  let hasContentOnRecord = false;

  const pushField = () => {
    currentFields.push(fieldWasQuoted ? currentValue : currentValue.trim());
    currentValue = "";
    fieldWasQuoted = false;
  };

  const finalizeRecord = () => {
    const isCompletelyEmpty =
      currentFields.length === 0 &&
      !fieldWasQuoted &&
      currentValue.trim().length === 0;

    if (isCompletelyEmpty) {
      ignoredEmptyLineNumbers.push(recordStartLine);
    } else {
      pushField();
      records.push({
        lineNumber: recordStartLine,
        fields: currentFields,
      });
    }

    currentFields = [];
    currentValue = "";
    fieldWasQuoted = false;
    hasContentOnRecord = false;
  };

  for (let i = 0; i < normalizedText.length; i += 1) {
    const ch = normalizedText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (normalizedText[i + 1] === '"') {
          currentValue += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") {
          currentLine += 1;
        }
        currentValue += ch;
      }
      continue;
    }

    if (!hasContentOnRecord) {
      recordStartLine = currentLine;
    }

    if (ch === '"' && currentValue.trim().length === 0) {
      inQuotes = true;
      fieldWasQuoted = true;
      quoteStartLine = currentLine;
      hasContentOnRecord = true;
      currentValue = "";
      continue;
    }

    if (ch === delimiter) {
      hasContentOnRecord = true;
      pushField();
      continue;
    }

    if (ch === "\n") {
      finalizeRecord();
      currentLine += 1;
      recordStartLine = currentLine;
      continue;
    }

    if (ch !== " " && ch !== "\t") {
      hasContentOnRecord = true;
    }
    currentValue += ch;
  }

  if (inQuotes) {
    throw new DatasetParseError(
      `Unclosed quotation mark starting on line ${quoteStartLine}.`,
    );
  }

  if (hasContentOnRecord || currentFields.length > 0 || currentValue.length > 0) {
    finalizeRecord();
  }

  return { records, ignoredEmptyLineNumbers };
}

function parseSingleColumnRecords(normalizedText: string): {
  records: RawRecord[];
  ignoredEmptyLineNumbers: number[];
} {
  const lines = normalizedText.split("\n");
  const records: RawRecord[] = [];
  const ignoredEmptyLineNumbers: number[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const lineNumber = i + 1;
    const trimmed = lines[i].trim();
    if (trimmed.length === 0) {
      ignoredEmptyLineNumbers.push(lineNumber);
      continue;
    }
    records.push({
      lineNumber,
      fields: [trimmed],
    });
  }

  return { records, ignoredEmptyLineNumbers };
}

/**
 * Flags lines where a row's field count differs from the expected column count
 * AND another supported delimiter appears inside its unquoted text (mixed delimiters).
 */
function findMixedDelimiterLines(
  normalizedText: string,
  activeDelimiter: DatasetDelimiter | null,
  records: RawRecord[],
  expectedColumnCount: number,
): number[] {
  const otherDelimiters = CANDIDATE_DELIMITERS.filter(
    (d) => d !== activeDelimiter,
  );
  if (otherDelimiters.length === 0) return [];

  const rawLines = normalizedText.split("\n");
  const mixedLines: number[] = [];

  for (const record of records) {
    const lineText = rawLines[record.lineNumber - 1] ?? "";
    const countDiffers = record.fields.length !== expectedColumnCount;

    if (activeDelimiter === null) {
      // Single-column mode: check if some lines actually contain delimiters.
      const hasOther = otherDelimiters.some(
        (d) => countUnquotedDelimiter(lineText, d) > 0,
      );
      if (hasOther) {
        mixedLines.push(record.lineNumber);
      }
      continue;
    }

    if (countDiffers) {
      const hasAlternate = otherDelimiters.some(
        (d) => countUnquotedDelimiter(lineText, d) > 0,
      );
      if (hasAlternate) {
        mixedLines.push(record.lineNumber);
      }
    }
  }

  return mixedLines;
}

/**
 * Low-level RFC-4180 tabular grid parser shared by `parseDatasetText` and
 * the per-placeholder distribution engine (`specs/002-editor-revamp`, T029).
 * Preserves quoted delimiters, escaped quotes (`""`), embedded newlines,
 * ignored blank line numbers, and mixed-delimiter markers.
 */
export function parseTabularGrid(
  rawText: string,
  options: ParseTabularGridOptions = {},
): ParsedTabularGrid {
  if (typeof rawText !== "string") {
    throw new DatasetParseError("Dataset input must be plain text.");
  }

  if (rawText.includes("\0")) {
    throw new DatasetParseError(
      "Dataset input appears to be binary or contains null bytes. Upload a plain UTF-8 CSV or TXT file.",
    );
  }

  const source = options.source ?? "paste";
  const normalizedText = normalizeNewlines(rawText);
  const explicit = mapExplicitDelimiter(options.delimiter ?? "auto");
  const delimiter =
    explicit === "auto"
      ? detectDatasetDelimiter(normalizedText, source)
      : explicit;

  const { records, ignoredEmptyLineNumbers } =
    delimiter === null
      ? parseSingleColumnRecords(normalizedText)
      : parseDelimitedRecords(normalizedText, delimiter);

  const expectedCols = records[0]?.fields.length ?? 0;
  const mixedDelimiterLineNumbers =
    records.length > 0
      ? findMixedDelimiterLines(
          normalizedText,
          delimiter,
          records,
          expectedCols,
        )
      : [];

  return {
    normalizedText,
    delimiter,
    records,
    ignoredEmptyLineNumbers,
    mixedDelimiterLineNumbers,
  };
}

/**
 * Parses CSV, delimited TXT, or pasted text lines completely in-memory.
 */
export function parseDatasetText(
  rawText: string,
  options: ParseDatasetOptions,
): ParsedDataset {
  const {
    normalizedText: normalized,
    delimiter,
    records,
    ignoredEmptyLineNumbers,
  } = parseTabularGrid(rawText, {
    delimiter: options.delimiter ?? "auto",
    source: options.source,
  });

  const hasHeaderRow =
    options.hasHeaderRow !== undefined
      ? options.hasHeaderRow
      : options.source !== "paste";

  if (records.length === 0) {
    return {
      source: options.source,
      delimiter,
      hasHeaderRow,
      headers: [],
      duplicateHeaders: [],
      emptyHeaderIndices: [],
      rows: [],
      ignoredEmptyLineNumbers,
      mixedDelimiterLineNumbers: [],
    };
  }

  let headers: string[];
  let dataRecords: RawRecord[];
  const emptyHeaderIndices: number[] = [];
  const duplicateHeaders: string[] = [];

  if (hasHeaderRow) {
    const headerRecord = records[0];
    const seen = new Set<string>();
    const dupSet = new Set<string>();

    headers = headerRecord.fields.map((rawHeader, idx) => {
      const trimmed = rawHeader.trim();
      if (trimmed.length === 0) {
        emptyHeaderIndices.push(idx);
        return "";
      }
      if (seen.has(trimmed)) {
        dupSet.add(trimmed);
      }
      seen.add(trimmed);
      return trimmed;
    });
    duplicateHeaders.push(...dupSet);
    dataRecords = records.slice(1);
  } else {
    const columnCount = Math.max(1, records[0].fields.length);
    headers = Array.from(
      { length: columnCount },
      (_, idx) => `Column ${idx + 1}`,
    );
    dataRecords = records;
  }

  const rows: ParsedDatasetRow[] = dataRecords.map((record, rowIndex) => {
    const values: Record<string, string> = {};
    for (let colIdx = 0; colIdx < headers.length; colIdx += 1) {
      const headerName = headers[colIdx];
      if (!headerName) continue;
      if (!(headerName in values)) {
        values[headerName] = record.fields[colIdx] ?? "";
      }
    }

    return {
      rowIndex,
      lineNumber: record.lineNumber,
      rawFields: record.fields,
      values,
    };
  });

  const mixedDelimiterLineNumbers = findMixedDelimiterLines(
    normalized,
    delimiter,
    dataRecords,
    headers.length,
  );

  return {
    source: options.source,
    delimiter,
    hasHeaderRow,
    headers,
    duplicateHeaders,
    emptyHeaderIndices,
    rows,
    ignoredEmptyLineNumbers,
    mixedDelimiterLineNumbers,
  };
}

/**
 * Reads and parses an uploaded CSV or delimited TXT `File` entirely in-memory.
 */
export async function parseDatasetFile(
  file: File,
  options: Omit<ParseDatasetOptions, "source"> = {},
): Promise<ParsedDataset> {
  const filename = file.name?.trim() ?? "";
  const dotIndex = filename.lastIndexOf(".");
  const ext = dotIndex >= 0 ? filename.slice(dotIndex).toLowerCase() : "";

  if (!ALLOWED_DATASET_EXTENSIONS.has(ext)) {
    throw new DatasetParseError(
      "Unsupported dataset file type. Please upload a .csv or .txt file.",
    );
  }

  if (file.size === 0) {
    throw new DatasetParseError("The uploaded dataset file is empty.");
  }

  const source: DatasetSourceType = ext === ".csv" ? "csv" : "txt";
  const text = await file.text();

  return parseDatasetText(text, {
    ...options,
    source,
  });
}

export function formatDelimiterLabel(delimiter: DatasetDelimiter | null): string {
  switch (delimiter) {
    case ",":
      return "Comma (,)";
    case "\t":
      return "Tab (\\t)";
    case "|":
      return "Pipe (|)";
    case null:
      return "Single column (none)";
  }
}
