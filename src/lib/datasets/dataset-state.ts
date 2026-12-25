import { decodeColumn, encodeColumn } from "@/lib/datasets/column-codec";
import {
  distributeDatasetInput,
  type DatasetNotice,
  type DatasetSnapshot,
} from "@/lib/datasets/distribution";
import {
  DatasetParseError,
  parseDatasetText,
  type DelimiterOption,
} from "@/lib/datasets/parser";

/**
 * Pure ephemeral client-memory dataset state reducer, validation, preview selector,
 * and canonical RFC-4180 CSV export serializer per `specs/002-editor-revamp/data-model.md` (T032).
 *
 * Guarantees:
 * - Zero database or browser persistence (in-memory React state only).
 * - Never silently truncates, pads, or positionally remaps mismatched values.
 */

export interface FallbackDatasetGrid {
  headers: string[];
  rows: string[][];
}

export interface RetainedUploadedFile {
  name: string;
  rawText: string;
  source: "csv" | "txt";
  delimiter: DelimiterOption;
  hasHeaderRow: boolean;
}

export interface DatasetState {
  orderedFieldKeys: string[];
  fields: Record<string, string[]>;
  fieldTexts: Record<string, string>;
  fieldDecodeErrors: Record<string, string>;
  rowIndex: number;
  notices: DatasetNotice[];
  undoSnapshot: DatasetSnapshot | null;
  distributionError: string | null;
  syncWarning: string | null;
  manualSampleData: Record<string, string>;
  fallbackGrid: FallbackDatasetGrid | null;
  uploadedFile: RetainedUploadedFile | null;
}

export interface DatasetStateError {
  code:
    | "DISTRIBUTION_ERROR"
    | "COLUMN_PARSE_ERROR"
    | "MISSING_FIELD_VALUES"
    | "UNEQUAL_ROW_COUNTS"
    | "NO_ROWS_SELECTED"
    | "EMPTY_FALLBACK_GRID";
  message: string;
  fieldKey?: string;
}

export interface DatasetStateWarning {
  code:
    | "EMPTY_CELL"
    | "UNMATCHED_HEADERS"
    | "SYNC_WARNING"
    | "ZERO_PLACEHOLDER_UPLOAD_ONLY";
  message: string;
  fieldKey?: string;
  rowIndex?: number;
}

export interface DatasetValidation {
  valid: boolean;
  rowCount: number;
  errors: DatasetStateError[];
  warnings: DatasetStateWarning[];
}

export interface CanonicalExportCsvPayload {
  csvText: string;
  headers: string[];
  columnMapping: Record<string, string>;
  rowCount: number;
}

export type DatasetAction =
  | {
      type: "PASTE_INTO_FIELD";
      targetFieldKey: string;
      rawText: string;
      delimiter?: DelimiterOption;
    }
  | {
      type: "SET_FIELD_TEXT";
      fieldKey: string;
      text: string;
    }
  | {
      type: "UPLOAD_FILE_TEXT";
      name: string;
      rawText: string;
      source: "csv" | "txt";
      delimiter: DelimiterOption;
      hasHeaderRow: boolean;
    }
  | {
      type: "UPDATE_UPLOAD_OPTIONS";
      delimiter: DelimiterOption;
      hasHeaderRow: boolean;
    }
  | {
      type: "SET_ROW_INDEX";
      rowIndex: number;
    }
  | {
      type: "UNDO_DISTRIBUTION";
    }
  | {
      type: "CLEAR_DATASET";
    }
  | {
      type: "RECONCILE_FIELD_KEYS";
      orderedFieldKeys: string[];
    }
  | {
      type: "SET_MANUAL_SAMPLE_VALUE";
      fieldKey: string;
      value: string;
    };

function buildFieldTexts(
  fields: Record<string, string[]>,
  orderedFieldKeys: readonly string[],
): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const key of orderedFieldKeys) {
    texts[key] = encodeColumn(fields[key] ?? []);
  }
  return texts;
}

function clampRowIndex(rowIndex: number, rowCount: number): number {
  if (rowCount <= 0) return 0;
  return Math.min(rowCount - 1, Math.max(0, Math.floor(rowIndex)));
}

export function createDatasetState(
  orderedFieldKeys: readonly string[],
  initialManualSampleData: Record<string, string> = {
    recipient_name: "Alex Morgan",
  },
): DatasetState {
  const keys = [...orderedFieldKeys];
  const fields: Record<string, string[]> = {};
  const fieldTexts: Record<string, string> = {};
  for (const key of keys) {
    fields[key] = [];
    fieldTexts[key] = "";
  }

  return {
    orderedFieldKeys: keys,
    fields,
    fieldTexts,
    fieldDecodeErrors: {},
    rowIndex: 0,
    notices: [],
    undoSnapshot: null,
    distributionError: null,
    syncWarning: null,
    manualSampleData: { ...initialManualSampleData },
    fallbackGrid: null,
    uploadedFile: null,
  };
}

export function hasAnyDatasetData(state: DatasetState): boolean {
  if (state.distributionError) return true;
  if (state.fallbackGrid && state.fallbackGrid.rows.length > 0) return true;
  if (Object.keys(state.fieldDecodeErrors).length > 0) return true;
  return state.orderedFieldKeys.some(
    (key) =>
      (state.fields[key]?.length ?? 0) > 0 ||
      (state.fieldTexts[key]?.trim().length ?? 0) > 0,
  );
}

function applyFileUploadToState(
  state: DatasetState,
  upload: RetainedUploadedFile,
): DatasetState {
  // Zero-placeholder fallback grid mode (FR-038 / data-model.md)
  if (state.orderedFieldKeys.length === 0) {
    try {
      const parsed = parseDatasetText(upload.rawText, {
        source: upload.source,
        delimiter: upload.delimiter,
        hasHeaderRow: upload.hasHeaderRow,
      });

      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        return {
          ...state,
          uploadedFile: upload,
          fallbackGrid: null,
          distributionError:
            "Uploaded file contains zero usable data rows.",
        };
      }

      const ragged = parsed.rows.find(
        (row) => row.rawFields.length !== parsed.headers.length,
      );
      if (ragged) {
        return {
          ...state,
          uploadedFile: upload,
          fallbackGrid: null,
          distributionError: `Line ${ragged.lineNumber} has ${ragged.rawFields.length} field(s), expected ${parsed.headers.length}.`,
        };
      }

      if (parsed.duplicateHeaders.length > 0) {
        return {
          ...state,
          uploadedFile: upload,
          fallbackGrid: null,
          distributionError: `Duplicate headers found: ${parsed.duplicateHeaders.join(", ")}.`,
        };
      }

      return {
        ...state,
        uploadedFile: upload,
        fallbackGrid: {
          headers: parsed.headers,
          rows: parsed.rows.map((row) =>
            parsed.headers.map((_, idx) => row.rawFields[idx] ?? ""),
          ),
        },
        distributionError: null,
        notices: [],
        rowIndex: 0,
      };
    } catch (err) {
      return {
        ...state,
        uploadedFile: upload,
        fallbackGrid: null,
        distributionError:
          err instanceof DatasetParseError
            ? err.message
            : "Could not parse the uploaded dataset file.",
      };
    }
  }

  const dist = distributeDatasetInput({
    rawText: upload.rawText,
    orderedFieldKeys: state.orderedFieldKeys,
    targetFieldKey: state.orderedFieldKeys[0],
    delimiter: upload.delimiter,
    hasHeaderRow: upload.hasHeaderRow,
    source: upload.source,
    currentSnapshot: {
      fields: state.fields,
      fieldTexts: state.fieldTexts,
      notices: state.notices,
      rowIndex: state.rowIndex,
    },
  });

  if (!dist.ok || !dist.fields) {
    return {
      ...state,
      uploadedFile: upload,
      distributionError: dist.error ?? "Could not distribute uploaded file.",
    };
  }

  return {
    ...state,
    uploadedFile: upload,
    fields: dist.fields,
    fieldTexts: buildFieldTexts(dist.fields, state.orderedFieldKeys),
    fieldDecodeErrors: {},
    rowIndex: 0,
    notices: dist.notices,
    undoSnapshot: dist.snapshotBefore ?? null,
    distributionError: null,
    syncWarning: null,
    fallbackGrid: null,
  };
}

export function reconcileFieldKeys(
  state: DatasetState,
  nextOrderedFieldKeys: readonly string[],
): DatasetState {
  const nextKeys = [...nextOrderedFieldKeys];
  if (
    nextKeys.length === state.orderedFieldKeys.length &&
    nextKeys.every((key, idx) => key === state.orderedFieldKeys[idx])
  ) {
    return state;
  }

  const prevSet = new Set(state.orderedFieldKeys);
  const nextSet = new Set(nextKeys);
  const added = nextKeys.filter((k) => !prevSet.has(k));
  const removed = state.orderedFieldKeys.filter((k) => !nextSet.has(k));

  const hadData = hasAnyDatasetData(state);

  const nextFields: Record<string, string[]> = {};
  const nextFieldTexts: Record<string, string> = {};
  const nextDecodeErrors: Record<string, string> = {};

  for (const key of nextKeys) {
    if (prevSet.has(key)) {
      nextFields[key] = [...(state.fields[key] ?? [])];
      nextFieldTexts[key] = state.fieldTexts[key] ?? encodeColumn(nextFields[key]);
      if (state.fieldDecodeErrors[key]) {
        nextDecodeErrors[key] = state.fieldDecodeErrors[key];
      }
    } else {
      nextFields[key] = [];
      nextFieldTexts[key] = "";
    }
  }

  let syncWarning = state.syncWarning;
  if (hadData && (added.length > 0 || removed.length > 0)) {
    const parts: string[] = [];
    if (added.length > 0) {
      parts.push(`added ${added.map((k) => `{${k}}`).join(", ")}`);
    }
    if (removed.length > 0) {
      parts.push(`removed ${removed.map((k) => `{${k}}`).join(", ")}`);
    }
    syncWarning = `Placeholder fields changed (${parts.join("; ")}). Review your dataset values before exporting.`;
  }

  const nextState: DatasetState = {
    ...state,
    orderedFieldKeys: nextKeys,
    fields: nextFields,
    fieldTexts: nextFieldTexts,
    fieldDecodeErrors: nextDecodeErrors,
    syncWarning,
    // Drop stale undo snapshot if placeholder schema changed underneath it
    undoSnapshot: added.length > 0 || removed.length > 0 ? null : state.undoSnapshot,
  };

  const validation = validateDatasetState(nextState);
  return {
    ...nextState,
    rowIndex: clampRowIndex(nextState.rowIndex, validation.rowCount),
  };
}

export function datasetReducer(
  state: DatasetState,
  action: DatasetAction,
): DatasetState {
  switch (action.type) {
    case "PASTE_INTO_FIELD": {
      const dist = distributeDatasetInput({
        rawText: action.rawText,
        orderedFieldKeys: state.orderedFieldKeys,
        targetFieldKey: action.targetFieldKey,
        delimiter: action.delimiter ?? "auto",
        source: "paste",
        currentSnapshot: {
          fields: state.fields,
          fieldTexts: state.fieldTexts,
          notices: state.notices,
          rowIndex: state.rowIndex,
        },
      });

      if (!dist.ok || !dist.fields) {
        return {
          ...state,
          distributionError:
            dist.error ?? "Pasted data could not be distributed.",
        };
      }

      const nextTexts = buildFieldTexts(dist.fields, state.orderedFieldKeys);
      const nextState: DatasetState = {
        ...state,
        fields: dist.fields,
        fieldTexts: nextTexts,
        fieldDecodeErrors: {},
        rowIndex: 0,
        notices: dist.notices,
        undoSnapshot: dist.snapshotBefore ?? null,
        distributionError: null,
        syncWarning: null,
      };
      return nextState;
    }

    case "SET_FIELD_TEXT": {
      if (!state.orderedFieldKeys.includes(action.fieldKey)) {
        return state;
      }

      const decoded = decodeColumn(action.text);
      const nextFieldTexts = {
        ...state.fieldTexts,
        [action.fieldKey]: action.text,
      };
      const nextDecodeErrors = { ...state.fieldDecodeErrors };
      const nextFields = { ...state.fields };

      if (decoded.error) {
        nextDecodeErrors[action.fieldKey] = decoded.error;
      } else {
        delete nextDecodeErrors[action.fieldKey];
        nextFields[action.fieldKey] = decoded.values;
      }

      const nextState: DatasetState = {
        ...state,
        fields: nextFields,
        fieldTexts: nextFieldTexts,
        fieldDecodeErrors: nextDecodeErrors,
      };

      const validation = validateDatasetState(nextState);
      return {
        ...nextState,
        rowIndex: clampRowIndex(nextState.rowIndex, validation.rowCount),
      };
    }

    case "UPLOAD_FILE_TEXT": {
      return applyFileUploadToState(state, {
        name: action.name,
        rawText: action.rawText,
        source: action.source,
        delimiter: action.delimiter,
        hasHeaderRow: action.hasHeaderRow,
      });
    }

    case "UPDATE_UPLOAD_OPTIONS": {
      if (!state.uploadedFile) return state;
      return applyFileUploadToState(state, {
        ...state.uploadedFile,
        delimiter: action.delimiter,
        hasHeaderRow: action.hasHeaderRow,
      });
    }

    case "SET_ROW_INDEX": {
      const validation = validateDatasetState(state);
      return {
        ...state,
        rowIndex: clampRowIndex(action.rowIndex, validation.rowCount),
      };
    }

    case "UNDO_DISTRIBUTION": {
      if (!state.undoSnapshot) return state;
      const snap = state.undoSnapshot;
      const restoredFields: Record<string, string[]> = {};
      const restoredTexts: Record<string, string> = {};
      for (const key of state.orderedFieldKeys) {
        restoredFields[key] = [...(snap.fields[key] ?? [])];
        restoredTexts[key] =
          snap.fieldTexts[key] !== undefined
            ? snap.fieldTexts[key]
            : encodeColumn(restoredFields[key]);
      }

      return {
        ...state,
        fields: restoredFields,
        fieldTexts: restoredTexts,
        fieldDecodeErrors: {},
        rowIndex: snap.rowIndex,
        notices: [...snap.notices],
        undoSnapshot: null,
        distributionError: null,
      };
    }

    case "CLEAR_DATASET": {
      return createDatasetState(state.orderedFieldKeys, state.manualSampleData);
    }

    case "RECONCILE_FIELD_KEYS": {
      return reconcileFieldKeys(state, action.orderedFieldKeys);
    }

    case "SET_MANUAL_SAMPLE_VALUE": {
      return {
        ...state,
        manualSampleData: {
          ...state.manualSampleData,
          [action.fieldKey]: action.value,
        },
      };
    }
  }
}

/**
 * Derives validation status, row count, blocking errors, and non-blocking warnings
 * from the canonical shared `DatasetState` per `data-model.md`.
 */
export function validateDatasetState(
  state: DatasetState,
  selectedRowIndices?: readonly number[],
): DatasetValidation {
  const errors: DatasetStateError[] = [];
  const warnings: DatasetStateWarning[] = [];

  if (state.syncWarning) {
    warnings.push({
      code: "SYNC_WARNING",
      message: state.syncWarning,
    });
  }

  for (const notice of state.notices) {
    if (notice.code === "UNMATCHED_HEADERS_MAPPED") {
      warnings.push({
        code: "UNMATCHED_HEADERS",
        message: notice.message,
      });
    }
  }

  if (state.distributionError) {
    errors.push({
      code: "DISTRIBUTION_ERROR",
      message: state.distributionError,
    });
  }

  // Zero-placeholder designs use upload-only fallback grid
  if (state.orderedFieldKeys.length === 0) {
    warnings.push({
      code: "ZERO_PLACEHOLDER_UPLOAD_ONLY",
      message:
        "This design has no dynamic placeholder fields. Upload a CSV/TXT file to drive row count and filename tokens.",
    });

    if (!state.fallbackGrid || state.fallbackGrid.rows.length === 0) {
      return {
        valid: false,
        rowCount: 0,
        errors,
        warnings,
      };
    }

    const rowCount = state.fallbackGrid.rows.length;
    if (selectedRowIndices !== undefined && selectedRowIndices.length === 0) {
      errors.push({
        code: "NO_ROWS_SELECTED",
        message: "Select at least one row to export.",
      });
    }

    return {
      valid: errors.length === 0 && rowCount > 0,
      rowCount,
      errors,
      warnings,
    };
  }

  // Per-field codec errors (e.g. unclosed quotes)
  for (const key of state.orderedFieldKeys) {
    const decodeErr = state.fieldDecodeErrors[key];
    if (decodeErr) {
      errors.push({
        code: "COLUMN_PARSE_ERROR",
        fieldKey: key,
        message: `Field "{${key}}": ${decodeErr}`,
      });
    }
  }

  if (!hasAnyDatasetData(state)) {
    return {
      valid: false,
      rowCount: 0,
      errors,
      warnings,
    };
  }

  const counts = state.orderedFieldKeys.map((key) => ({
    key,
    count: state.fields[key]?.length ?? 0,
  }));

  const emptyFields = counts.filter((c) => c.count === 0);
  const nonEmptyFields = counts.filter((c) => c.count > 0);

  for (const item of emptyFields) {
    errors.push({
      code: "MISSING_FIELD_VALUES",
      fieldKey: item.key,
      message: `Field "{${item.key}}" is empty. Enter or paste values for every placeholder field.`,
    });
  }

  let rowCount = 0;
  if (nonEmptyFields.length > 0) {
    const distinctCounts = new Set(nonEmptyFields.map((c) => c.count));
    if (distinctCounts.size > 1) {
      const breakdown = nonEmptyFields
        .map((c) => `"{${c.key}}" has ${c.count} row(s)`)
        .join(", ");
      for (const item of nonEmptyFields) {
        errors.push({
          code: "UNEQUAL_ROW_COUNTS",
          fieldKey: item.key,
          message: `Row count mismatch across fields: ${breakdown}.`,
        });
      }
      rowCount = Math.max(...nonEmptyFields.map((c) => c.count));
    } else {
      rowCount = nonEmptyFields[0].count;
    }
  }

  if (
    errors.length === 0 &&
    selectedRowIndices !== undefined &&
    selectedRowIndices.length === 0
  ) {
    errors.push({
      code: "NO_ROWS_SELECTED",
      message: "Select at least one row to export.",
    });
  }

  // Warn on empty cell values without blocking export
  if (errors.length === 0 && rowCount > 0) {
    const indicesToInspect =
      selectedRowIndices ?? Array.from({ length: rowCount }, (_, idx) => idx);
    let emptyCellCount = 0;

    for (const rowIdx of indicesToInspect) {
      for (const key of state.orderedFieldKeys) {
        const val = state.fields[key]?.[rowIdx] ?? "";
        if (val.trim().length === 0) {
          emptyCellCount += 1;
          if (emptyCellCount <= 3) {
            warnings.push({
              code: "EMPTY_CELL",
              fieldKey: key,
              rowIndex: rowIdx,
              message: `Row ${rowIdx + 1} has an empty value for "{${key}}".`,
            });
          }
        }
      }
    }
    if (emptyCellCount > 3) {
      warnings.push({
        code: "EMPTY_CELL",
        message: `...and ${emptyCellCount - 3} more empty cell(s) across selected rows.`,
      });
    }
  }

  return {
    valid: errors.length === 0 && rowCount > 0,
    rowCount,
    errors,
    warnings,
  };
}

/**
 * Returns the active row values for live canvas preview when valid, or `null`
 * (signaling fallback to `manualSampleData`).
 */
export function getActivePreviewRow(
  state: DatasetState,
): Record<string, string> | null {
  if (state.orderedFieldKeys.length === 0) return null;
  const validation = validateDatasetState(state);
  if (!validation.valid || validation.rowCount <= 0) return null;

  const safeIndex = clampRowIndex(state.rowIndex, validation.rowCount);
  const row: Record<string, string> = {};
  for (const key of state.orderedFieldKeys) {
    row[key] = state.fields[key]?.[safeIndex] ?? "";
  }
  return row;
}

function escapeCsvCell(value: string): string {
  const normalized = value.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  if (
    normalized.includes(",") ||
    normalized.includes('"') ||
    normalized.includes("\n")
  ) {
    return `"${normalized.replaceAll('"', '""')}"`;
  }
  return normalized;
}

/**
 * Serializes canonical dataset rows (or zero-placeholder fallback grid) to
 * RFC-4180 CSV accepted directly by `POST /api/designs/{id}/exports`
 * (`delimiter=comma`, `has_header_row=true`, identity `column_mapping`).
 */
export function serializeDatasetToCanonicalCsv(
  state: DatasetState,
  selectedRowIndices?: readonly number[],
): CanonicalExportCsvPayload | null {
  const validation = validateDatasetState(state, selectedRowIndices);
  if (!validation.valid || validation.rowCount <= 0) {
    return null;
  }

  const allIndices = Array.from({ length: validation.rowCount }, (_, i) => i);
  const indices =
    selectedRowIndices !== undefined
      ? selectedRowIndices.filter((i) => i >= 0 && i < validation.rowCount)
      : allIndices;

  if (indices.length === 0) return null;

  if (state.orderedFieldKeys.length === 0) {
    if (!state.fallbackGrid) return null;
    const { headers, rows } = state.fallbackGrid;
    const lines = [
      headers.map(escapeCsvCell).join(","),
      ...indices.map((idx) =>
        headers.map((_, colIdx) => escapeCsvCell(rows[idx]?.[colIdx] ?? "")).join(","),
      ),
    ];
    return {
      csvText: lines.join("\n"),
      headers: [...headers],
      columnMapping: {},
      rowCount: indices.length,
    };
  }

  const headers = [...state.orderedFieldKeys];
  const columnMapping: Record<string, string> = {};
  for (const key of headers) {
    columnMapping[key] = key;
  }

  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...indices.map((idx) =>
      headers
        .map((key) => escapeCsvCell(state.fields[key]?.[idx] ?? ""))
        .join(","),
    ),
  ];

  return {
    csvText: lines.join("\n"),
    headers,
    columnMapping,
    rowCount: indices.length,
  };
}
