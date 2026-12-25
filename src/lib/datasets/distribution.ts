import { encodeColumn } from "@/lib/datasets/column-codec";
import {
  DatasetParseError,
  parseTabularGrid,
  type DatasetSourceType,
  type DelimiterOption,
} from "@/lib/datasets/parser";

/**
 * Pure per-placeholder dataset distribution engine per
 * `specs/002-editor-revamp/data-model.md` and
 * `specs/002-editor-revamp/contracts/dataset-ui-contract.md` (T031).
 */

export interface DatasetNotice {
  code:
    | "SINGLE_COLUMN_REPLACED"
    | "MULTI_COLUMN_REPLACED"
    | "HEADER_REDIRECTED"
    | "UNMATCHED_HEADERS_MAPPED"
    | "UNFILLED_FIELDS";
  message: string;
}

export interface DatasetSnapshot {
  fields: Record<string, string[]>;
  fieldTexts: Record<string, string>;
  notices: DatasetNotice[];
  rowIndex: number;
}

export interface DistributeDatasetInput {
  rawText: string;
  orderedFieldKeys: readonly string[];
  targetFieldKey?: string;
  delimiter?: DelimiterOption;
  /** Optional explicit override (e.g. file upload header checkbox). Undefined = auto-detect. */
  hasHeaderRow?: boolean;
  source?: DatasetSourceType;
  currentSnapshot?: DatasetSnapshot;
}

export interface DistributionResult {
  ok: boolean;
  fields?: Record<string, string[]>;
  notices: DatasetNotice[];
  error?: string;
  replacedAllFields: boolean;
  snapshotBefore?: DatasetSnapshot;
}

/**
 * Normalizes a header or placeholder field key for matching:
 * trim, lowercase, collapse non-alphanumeric runs to `_`, strip leading/trailing `_`.
 */
export function normalizeFieldMatchKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function cloneFieldsMap(
  fields: Record<string, string[]>,
  orderedFieldKeys: readonly string[],
): Record<string, string[]> {
  const copy: Record<string, string[]> = {};
  for (const key of orderedFieldKeys) {
    copy[key] = [...(fields[key] ?? [])];
  }
  return copy;
}

function buildSnapshotFromFields(
  snapshot: DatasetSnapshot | undefined,
  orderedFieldKeys: readonly string[],
): DatasetSnapshot {
  if (!snapshot) {
    const emptyFields: Record<string, string[]> = {};
    const emptyTexts: Record<string, string> = {};
    for (const key of orderedFieldKeys) {
      emptyFields[key] = [];
      emptyTexts[key] = "";
    }
    return {
      fields: emptyFields,
      fieldTexts: emptyTexts,
      notices: [],
      rowIndex: 0,
    };
  }

  const fields = cloneFieldsMap(snapshot.fields, orderedFieldKeys);
  const fieldTexts: Record<string, string> = {};
  for (const key of orderedFieldKeys) {
    fieldTexts[key] =
      snapshot.fieldTexts[key] !== undefined
        ? snapshot.fieldTexts[key]
        : encodeColumn(fields[key] ?? []);
  }

  return {
    fields,
    fieldTexts,
    notices: [...snapshot.notices],
    rowIndex: snapshot.rowIndex,
  };
}

function hasExistingValues(
  fields: Record<string, string[]>,
  keys: readonly string[],
): boolean {
  return keys.some((key) => (fields[key]?.length ?? 0) > 0);
}

/**
 * Parses raw pasted or uploaded tabular text and distributes columns across
 * `orderedFieldKeys` without mutating inputs.
 */
export function distributeDatasetInput(
  input: DistributeDatasetInput,
): DistributionResult {
  const { orderedFieldKeys } = input;
  const snapshotBefore = buildSnapshotFromFields(
    input.currentSnapshot,
    orderedFieldKeys,
  );

  if (orderedFieldKeys.length === 0) {
    return {
      ok: false,
      notices: [],
      error:
        "This design has no dynamic placeholder fields to populate. Add a Dynamic Text layer first.",
      replacedAllFields: false,
    };
  }

  if (!input.rawText || input.rawText.trim().length === 0) {
    return {
      ok: false,
      notices: [],
      error: "Pasted or uploaded input is empty.",
      replacedAllFields: false,
    };
  }

  let grid;
  try {
    grid = parseTabularGrid(input.rawText, {
      delimiter: input.delimiter ?? "auto",
      source: input.source ?? "paste",
    });
  } catch (err) {
    return {
      ok: false,
      notices: [],
      error:
        err instanceof DatasetParseError
          ? err.message
          : "Could not parse the pasted or uploaded text.",
      replacedAllFields: false,
    };
  }

  if (grid.records.length === 0) {
    return {
      ok: false,
      notices: [],
      error: "No data rows were found in the input.",
      replacedAllFields: false,
    };
  }

  const columnCount = grid.records[0].fields.length;
  if (columnCount === 0) {
    return {
      ok: false,
      notices: [],
      error: "No columns were found in the input.",
      replacedAllFields: false,
    };
  }

  // Reject ragged/inconsistent rows rather than silently truncating or padding
  const raggedRow = grid.records.find(
    (record) => record.fields.length !== columnCount,
  );
  if (raggedRow) {
    return {
      ok: false,
      notices: [],
      error: `Line ${raggedRow.lineNumber} has ${raggedRow.fields.length} column(s), but ${columnCount} were expected. Fix missing or extra delimiters before importing.`,
      replacedAllFields: false,
    };
  }

  // Normalized lookup: normalizedKey -> canonical placeholder field key
  const normalizedToFieldKey = new Map<string, string>();
  for (const key of orderedFieldKeys) {
    const norm = normalizeFieldMatchKey(key);
    if (norm && !normalizedToFieldKey.has(norm)) {
      normalizedToFieldKey.set(norm, key);
    }
  }

  const firstRowHeaders = grid.records[0].fields.map((cell) => cell.trim());
  const autoMatchesHeader = firstRowHeaders.some((cell) =>
    normalizedToFieldKey.has(normalizeFieldMatchKey(cell)),
  );
  const useHeaderRow =
    input.hasHeaderRow !== undefined ? input.hasHeaderRow : autoMatchesHeader;

  const notices: DatasetNotice[] = [];

  // ---------------------------------------------------------------------------
  // CASE 1: Single-column input (replaces only target field or header-matched field)
  // ---------------------------------------------------------------------------
  if (columnCount === 1) {
    const headerMatchedKey = useHeaderRow
      ? normalizedToFieldKey.get(normalizeFieldMatchKey(firstRowHeaders[0]))
      : undefined;

    const dataRecords = useHeaderRow ? grid.records.slice(1) : grid.records;
    if (dataRecords.length === 0) {
      return {
        ok: false,
        notices: [],
        error: "Input contains only a header row and zero data rows.",
        replacedAllFields: false,
      };
    }

    const fallbackTarget =
      input.targetFieldKey && orderedFieldKeys.includes(input.targetFieldKey)
        ? input.targetFieldKey
        : orderedFieldKeys[0];

    const resolvedTarget = headerMatchedKey ?? fallbackTarget;
    const nextFields = cloneFieldsMap(snapshotBefore.fields, orderedFieldKeys);
    const hadPreviousTargetData = (nextFields[resolvedTarget]?.length ?? 0) > 0;
    nextFields[resolvedTarget] = dataRecords.map(
      (record) => record.fields[0] ?? "",
    );

    if (headerMatchedKey && headerMatchedKey !== fallbackTarget) {
      notices.push({
        code: "HEADER_REDIRECTED",
        message: `Header "${firstRowHeaders[0]}" matched "{${headerMatchedKey}}". Updated "{${headerMatchedKey}}" with ${dataRecords.length} row(s).`,
      });
    } else if (hadPreviousTargetData) {
      notices.push({
        code: "SINGLE_COLUMN_REPLACED",
        message: `Replaced existing values in "{${resolvedTarget}}" with ${dataRecords.length} row(s).`,
      });
    }

    return {
      ok: true,
      fields: nextFields,
      notices,
      replacedAllFields: false,
      snapshotBefore,
    };
  }

  // ---------------------------------------------------------------------------
  // CASE 2: Multi-column input (atomic replace-all across all placeholder fields)
  // ---------------------------------------------------------------------------
  const nextFields: Record<string, string[]> = {};
  for (const key of orderedFieldKeys) {
    nextFields[key] = [];
  }

  const hadAnyPreviousData = hasExistingValues(
    snapshotBefore.fields,
    orderedFieldKeys,
  );

  if (useHeaderRow) {
    const dataRecords = grid.records.slice(1);
    if (dataRecords.length === 0) {
      return {
        ok: false,
        notices: [],
        error: "Input contains a header row and zero data rows.",
        replacedAllFields: false,
      };
    }

    const matchedColToField = new Map<number, string>();
    const assignedFields = new Set<string>();
    const unmatchedCols: Array<{ index: number; header: string }> = [];

    for (let colIdx = 0; colIdx < columnCount; colIdx += 1) {
      const headerLabel = firstRowHeaders[colIdx] || `Column ${colIdx + 1}`;
      const matchedKey = normalizedToFieldKey.get(
        normalizeFieldMatchKey(headerLabel),
      );

      if (matchedKey) {
        if (assignedFields.has(matchedKey)) {
          return {
            ok: false,
            notices: [],
            error: `Ambiguous headers: multiple columns match placeholder "{${matchedKey}}". Rename duplicate columns before importing.`,
            replacedAllFields: false,
          };
        }
        matchedColToField.set(colIdx, matchedKey);
        assignedFields.add(matchedKey);
      } else {
        unmatchedCols.push({ index: colIdx, header: headerLabel });
      }
    }

    const unfilledFields = orderedFieldKeys.filter(
      (key) => !assignedFields.has(key),
    );

    if (unmatchedCols.length > unfilledFields.length) {
      const extraCols = unmatchedCols
        .slice(unfilledFields.length)
        .map((c) => `"${c.header}"`);
      return {
        ok: false,
        notices: [],
        error: `Input has ${columnCount} columns, but this design has ${orderedFieldKeys.length} placeholder field(s). Extra column(s) cannot be assigned: ${extraCols.join(", ")}.`,
        replacedAllFields: false,
      };
    }

    const unmatchedAssignments: string[] = [];
    for (let i = 0; i < unmatchedCols.length; i += 1) {
      const col = unmatchedCols[i];
      const fieldKey = unfilledFields[i];
      matchedColToField.set(col.index, fieldKey);
      assignedFields.add(fieldKey);
      unmatchedAssignments.push(`"${col.header}" -> {${fieldKey}}`);
    }

    for (const [colIdx, fieldKey] of matchedColToField.entries()) {
      nextFields[fieldKey] = dataRecords.map(
        (record) => record.fields[colIdx] ?? "",
      );
    }

    if (unmatchedAssignments.length > 0) {
      notices.push({
        code: "UNMATCHED_HEADERS_MAPPED",
        message: `Unmatched header(s) mapped in field order: ${unmatchedAssignments.join(", ")}.`,
      });
    }

    const stillEmptyFields = orderedFieldKeys.filter(
      (key) => !assignedFields.has(key),
    );
    if (stillEmptyFields.length > 0) {
      notices.push({
        code: "UNFILLED_FIELDS",
        message: `Input had fewer columns (${columnCount}) than placeholders (${orderedFieldKeys.length}). Unfilled field(s): ${stillEmptyFields.map((k) => `{${k}}`).join(", ")}.`,
      });
    }

    if (hadAnyPreviousData) {
      notices.unshift({
        code: "MULTI_COLUMN_REPLACED",
        message: `Replaced all placeholder fields with ${dataRecords.length} row(s) from the multi-column input.`,
      });
    }

    return {
      ok: true,
      fields: nextFields,
      notices,
      replacedAllFields: true,
      snapshotBefore,
    };
  }

  // Headerless multi-column mode: target field receives column 0, other fields in displayed order
  if (columnCount > orderedFieldKeys.length) {
    return {
      ok: false,
      notices: [],
      error: `Pasted data has ${columnCount} columns, but this design only has ${orderedFieldKeys.length} placeholder field(s). Remove ${columnCount - orderedFieldKeys.length} extra column(s) or add matching placeholder layers.`,
      replacedAllFields: false,
    };
  }

  const dataRecords = grid.records;
  const targetFirstOrder =
    input.targetFieldKey && orderedFieldKeys.includes(input.targetFieldKey)
      ? [
          input.targetFieldKey,
          ...orderedFieldKeys.filter((key) => key !== input.targetFieldKey),
        ]
      : [...orderedFieldKeys];

  for (let colIdx = 0; colIdx < columnCount; colIdx += 1) {
    const fieldKey = targetFirstOrder[colIdx];
    nextFields[fieldKey] = dataRecords.map(
      (record) => record.fields[colIdx] ?? "",
    );
  }

  const unfilledFields = targetFirstOrder.slice(columnCount);
  if (unfilledFields.length > 0) {
    notices.push({
      code: "UNFILLED_FIELDS",
      message: `Input had fewer columns (${columnCount}) than placeholders (${orderedFieldKeys.length}). Unfilled field(s): ${unfilledFields.map((k) => `{${k}}`).join(", ")}.`,
    });
  }

  if (hadAnyPreviousData) {
    notices.unshift({
      code: "MULTI_COLUMN_REPLACED",
      message: `Replaced all placeholder fields with ${dataRecords.length} row(s) distributed across columns.`,
    });
  }

  return {
    ok: true,
    fields: nextFields,
    notices,
    replacedAllFields: true,
    snapshotBefore,
  };
}
