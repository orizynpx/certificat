import type { ParsedDataset } from "@/lib/datasets/parser";

/**
 * Dataset row/column count and mapping validation utility.
 *
 * Implements FR-035, FR-036, FR-039, and FR-040:
 * - Reports unreadable/empty datasets, missing/duplicate headers, and inconsistent delimiters.
 * - Validates every row's field count against expected columns rather than silently misaligning.
 * - Validates placeholder mappings and notifies users of column/placeholder mismatches.
 */

export type DatasetValidationCode =
  | "EMPTY_DATASET"
  | "EMPTY_HEADERS"
  | "MISSING_HEADER_NAME"
  | "DUPLICATE_HEADERS"
  | "ROW_FIELD_COUNT_MISMATCH"
  | "MIXED_DELIMITERS"
  | "COLUMN_PLACEHOLDER_COUNT_MISMATCH"
  | "UNMAPPED_PLACEHOLDER"
  | "MISSING_MAPPED_HEADER"
  | "DUPLICATE_COLUMN_MAPPING"
  | "INVALID_ROW_SELECTION"
  | "EMPTY_MAPPED_VALUE";

export interface DatasetValidationIssue {
  severity: "error" | "warning";
  code: DatasetValidationCode;
  message: string;
  rowIndex?: number;
  lineNumber?: number;
  expectedCount?: number;
  actualCount?: number;
  fieldKey?: string;
  header?: string;
}

export interface ValidateDatasetOptions {
  /** Dynamic placeholder field keys defined on the target design. */
  placeholderKeys?: string[];
  /** Mapping from placeholder `field_key` -> dataset column header. */
  columnMapping?: Record<string, string>;
  /** Optional 0-based subset of row indices selected for export. */
  selectedRowIndices?: number[];
}

export interface DatasetValidationResult {
  valid: boolean;
  errors: DatasetValidationIssue[];
  warnings: DatasetValidationIssue[];
  summary: string | null;
}

const MAX_DETAILED_ROW_ERRORS = 10;

export function validateDataset(
  dataset: ParsedDataset,
  options: ValidateDatasetOptions = {},
): DatasetValidationResult {
  const errors: DatasetValidationIssue[] = [];
  const warnings: DatasetValidationIssue[] = [];

  // 1. Header checks
  if (dataset.headers.length === 0) {
    errors.push({
      severity: "error",
      code: "EMPTY_HEADERS",
      message:
        "No dataset columns were found. Upload a non-empty CSV/TXT file or paste at least one line of data.",
    });
  }

  if (dataset.emptyHeaderIndices.length > 0) {
    const colNumbers = dataset.emptyHeaderIndices.map((idx) => idx + 1).join(", ");
    errors.push({
      severity: "error",
      code: "MISSING_HEADER_NAME",
      message: `Missing column header name at column ${colNumbers}. Ensure every column has a header.`,
    });
  }

  if (dataset.duplicateHeaders.length > 0) {
    errors.push({
      severity: "error",
      code: "DUPLICATE_HEADERS",
      message: `Duplicate column header names detected: ${dataset.duplicateHeaders.join(", ")}. Each column header must be unique.`,
    });
  }

  // 2. Row presence check
  if (dataset.rows.length === 0) {
    errors.push({
      severity: "error",
      code: "EMPTY_DATASET",
      message:
        dataset.hasHeaderRow && dataset.headers.length > 0
          ? "Dataset contains headers but zero data rows."
          : "Dataset contains zero data rows. Add at least one row before exporting.",
    });
  }

  // 3. Per-row field count mismatch check (FR-040)
  const expectedColumnCount = dataset.headers.length;
  const mixedSet = new Set(dataset.mixedDelimiterLineNumbers);

  if (expectedColumnCount > 0 && dataset.rows.length > 0) {
    const mismatchedRows = dataset.rows.filter(
      (row) => row.rawFields.length !== expectedColumnCount,
    );

    for (const row of mismatchedRows.slice(0, MAX_DETAILED_ROW_ERRORS)) {
      const actualCount = row.rawFields.length;
      const direction =
        actualCount < expectedColumnCount ? "too few" : "too many";
      const mixedHint = mixedSet.has(row.lineNumber)
        ? " Another delimiter character was also detected on this line."
        : "";

      errors.push({
        severity: "error",
        code: "ROW_FIELD_COUNT_MISMATCH",
        rowIndex: row.rowIndex,
        lineNumber: row.lineNumber,
        expectedCount: expectedColumnCount,
        actualCount,
        message: `Line ${row.lineNumber} (Row ${row.rowIndex + 1}) has ${direction} fields: expected ${expectedColumnCount}, found ${actualCount}.${mixedHint}`,
      });
    }

    if (mismatchedRows.length > MAX_DETAILED_ROW_ERRORS) {
      const remaining = mismatchedRows.length - MAX_DETAILED_ROW_ERRORS;
      errors.push({
        severity: "error",
        code: "ROW_FIELD_COUNT_MISMATCH",
        message: `...and ${remaining} more ${remaining === 1 ? "row has" : "rows have"} a mismatched field count.`,
      });
    }
  }

  if (dataset.mixedDelimiterLineNumbers.length > 0) {
    const previewLines = dataset.mixedDelimiterLineNumbers
      .slice(0, 5)
      .join(", ");
    warnings.push({
      severity: "warning",
      code: "MIXED_DELIMITERS",
      message: `Inconsistent delimiter characters detected on line(s) ${previewLines}. Verify the selected delimiter matches your data.`,
    });
  }

  // 4. Placeholder count & column mapping checks (FR-035, FR-039)
  const uniquePlaceholders = Array.from(
    new Set(
      (options.placeholderKeys ?? [])
        .map((key) => key.trim())
        .filter((key) => key.length > 0),
    ),
  );
  const validHeadersSet = new Set(dataset.headers.filter((h) => h.length > 0));

  if (uniquePlaceholders.length > 0 && expectedColumnCount > 0) {
    if (expectedColumnCount < uniquePlaceholders.length) {
      errors.push({
        severity: "error",
        code: "COLUMN_PLACEHOLDER_COUNT_MISMATCH",
        expectedCount: uniquePlaceholders.length,
        actualCount: expectedColumnCount,
        message: `Dataset provides ${expectedColumnCount} ${expectedColumnCount === 1 ? "column" : "columns"}, but this design has ${uniquePlaceholders.length} placeholder fields (${uniquePlaceholders.join(", ")}). Separate values with a delimiter (comma, tab, or pipe) or update the design.`,
      });
    } else if (
      dataset.source === "paste" &&
      !dataset.hasHeaderRow &&
      expectedColumnCount > uniquePlaceholders.length
    ) {
      warnings.push({
        severity: "warning",
        code: "COLUMN_PLACEHOLDER_COUNT_MISMATCH",
        expectedCount: uniquePlaceholders.length,
        actualCount: expectedColumnCount,
        message: `Pasted text has ${expectedColumnCount} columns, while this design has ${uniquePlaceholders.length} placeholder ${uniquePlaceholders.length === 1 ? "field" : "fields"}. Confirm your column mapping below.`,
      });
    }
  }

  if (options.columnMapping !== undefined && uniquePlaceholders.length > 0) {
    const headerUsage = new Map<string, string[]>();

    for (const fieldKey of uniquePlaceholders) {
      const mappedHeader = options.columnMapping[fieldKey]?.trim() ?? "";

      if (!mappedHeader) {
        errors.push({
          severity: "error",
          code: "UNMAPPED_PLACEHOLDER",
          fieldKey,
          message: `Placeholder "{${fieldKey}}" is not mapped to any dataset column.`,
        });
        continue;
      }

      if (!validHeadersSet.has(mappedHeader)) {
        errors.push({
          severity: "error",
          code: "MISSING_MAPPED_HEADER",
          fieldKey,
          header: mappedHeader,
          message: `Placeholder "{${fieldKey}}" is mapped to "${mappedHeader}", which does not exist in the dataset headers.`,
        });
        continue;
      }

      const existing = headerUsage.get(mappedHeader) ?? [];
      existing.push(fieldKey);
      headerUsage.set(mappedHeader, existing);
    }

    for (const [header, mappedFields] of headerUsage.entries()) {
      if (mappedFields.length > 1) {
        warnings.push({
          severity: "warning",
          code: "DUPLICATE_COLUMN_MAPPING",
          header,
          message: `Column "${header}" is mapped to multiple placeholders (${mappedFields.join(", ")}).`,
        });
      }
    }
  }

  // 5. Row selection subset validation (FR-048)
  let rowsToInspect = dataset.rows;
  if (options.selectedRowIndices !== undefined) {
    if (options.selectedRowIndices.length === 0) {
      errors.push({
        severity: "error",
        code: "INVALID_ROW_SELECTION",
        message: "Select at least one row to export.",
      });
      rowsToInspect = [];
    } else {
      const invalidIndices = options.selectedRowIndices.filter(
        (idx) =>
          !Number.isInteger(idx) || idx < 0 || idx >= dataset.rows.length,
      );
      if (invalidIndices.length > 0) {
        errors.push({
          severity: "error",
          code: "INVALID_ROW_SELECTION",
          message: `Selected row indices are out of range: ${invalidIndices.slice(0, 5).join(", ")}.`,
        });
      } else {
        const selectedSet = new Set(options.selectedRowIndices);
        rowsToInspect = dataset.rows.filter((row) =>
          selectedSet.has(row.rowIndex),
        );
      }
    }
  }

  // 6. Warn if selected rows contain blank values for mapped placeholders
  if (
    options.columnMapping !== undefined &&
    uniquePlaceholders.length > 0 &&
    rowsToInspect.length > 0
  ) {
    let emptyCellWarnings = 0;
    for (const row of rowsToInspect) {
      for (const fieldKey of uniquePlaceholders) {
        const mappedHeader = options.columnMapping[fieldKey]?.trim();
        if (!mappedHeader || !validHeadersSet.has(mappedHeader)) continue;
        const val = row.values[mappedHeader];
        if (!val || val.trim().length === 0) {
          emptyCellWarnings += 1;
          if (emptyCellWarnings <= 3) {
            warnings.push({
              severity: "warning",
              code: "EMPTY_MAPPED_VALUE",
              rowIndex: row.rowIndex,
              lineNumber: row.lineNumber,
              fieldKey,
              header: mappedHeader,
              message: `Row ${row.rowIndex + 1} (Line ${row.lineNumber}) has an empty value for "{${fieldKey}}" (column "${mappedHeader}").`,
            });
          }
        }
      }
    }
    if (emptyCellWarnings > 3) {
      warnings.push({
        severity: "warning",
        code: "EMPTY_MAPPED_VALUE",
        message: `...and ${emptyCellWarnings - 3} more empty mapped cell(s) across selected rows.`,
      });
    }
  }

  const valid = errors.length === 0;
  const summary = valid
    ? null
    : errors.length === 1
      ? errors[0].message
      : `${errors.length} validation issues found: ${errors[0].message}`;

  return {
    valid,
    errors,
    warnings,
    summary,
  };
}

/**
 * Generates an initial best-effort placeholder -> header mapping by matching
 * exact/normalized header names, falling back to single-column auto-mapping.
 */
export function suggestColumnMapping(
  placeholderKeys: string[],
  headers: string[],
): Record<string, string> {
  const mapping: Record<string, string> = {};
  const validHeaders = headers.filter((h) => h.length > 0);
  if (validHeaders.length === 0) return mapping;

  const normalize = (value: string) =>
    value.toLowerCase().replace(/[^a-z0-9]+/g, "");

  const normalizedHeaders = validHeaders.map((header) => ({
    raw: header,
    norm: normalize(header),
  }));

  const uniqueKeys = Array.from(new Set(placeholderKeys));

  // Single-column convenience mapping when there is 1 placeholder and 1 column
  if (uniqueKeys.length === 1 && validHeaders.length === 1) {
    mapping[uniqueKeys[0]] = validHeaders[0];
    return mapping;
  }

  for (const key of uniqueKeys) {
    const exact = validHeaders.find(
      (h) => h.toLowerCase() === key.toLowerCase(),
    );
    if (exact) {
      mapping[key] = exact;
      continue;
    }

    const normKey = normalize(key);
    const fuzzy = normalizedHeaders.find(
      (h) =>
        h.norm === normKey ||
        h.norm.includes(normKey) ||
        normKey.includes(h.norm),
    );
    if (fuzzy) {
      mapping[key] = fuzzy.raw;
    }
  }

  // For pasted multi-column datasets without headers ("Column 1", "Column 2", ...),
  // auto-map sequentially when counts align and no header names matched.
  const allSynthetic = validHeaders.every((h, idx) => h === `Column ${idx + 1}`);
  if (allSynthetic && validHeaders.length >= uniqueKeys.length) {
    uniqueKeys.forEach((key, idx) => {
      if (!mapping[key] && validHeaders[idx]) {
        mapping[key] = validHeaders[idx];
      }
    });
  }

  return mapping;
}
