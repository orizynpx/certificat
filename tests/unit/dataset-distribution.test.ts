import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeColumn, encodeColumn } from "@/lib/datasets/column-codec";
import {
  createDatasetState,
  datasetReducer,
  getActivePreviewRow,
  reconcileFieldKeys,
  serializeDatasetToCanonicalCsv,
  validateDatasetState,
} from "@/lib/datasets/dataset-state";
import { distributeDatasetInput } from "@/lib/datasets/distribution";
import { parseDatasetText, parseTabularGrid } from "@/lib/datasets/parser";
import { suggestColumnMapping, validateDataset } from "@/lib/datasets/validator";

describe("Per-placeholder dataset distribution, codec, reducer & canonical CSV (002 Phase 6, T027)", () => {
  it("exposes parseTabularGrid handling RFC-4180 quotes, escaped quotes, and embedded newlines", () => {
    const raw =
      'recipient_name,program\n"Doe, ""Johnny""","Web\nEngineering"\nAlice,Design\n';
    const grid = parseTabularGrid(raw, { delimiter: "auto", source: "paste" });
    assert.equal(grid.delimiter, ",");
    assert.equal(grid.records.length, 3);
    assert.deepEqual(grid.records[1].fields, [
      'Doe, "Johnny"',
      "Web\nEngineering",
    ]);
  });

  it("round-trips values through encodeColumn / decodeColumn including commas, quotes, embedded newlines, and empty cells", () => {
    const samples = [
      "Alice Morgan",
      "Doe, Jane",
      'Say "Hello"',
      "Line 1\nLine 2",
      "",
      "Final Row",
    ];
    const encoded = encodeColumn(samples);
    const decoded = decodeColumn(encoded);
    assert.equal(decoded.error, undefined);
    assert.deepEqual(decoded.values, samples);

    // Trailing empty row round-trips cleanly
    const trailingEmpty = ["Alice", ""];
    assert.deepEqual(decodeColumn(encodeColumn(trailingEmpty)).values, trailingEmpty);

    // Final trailing newline entered manually is ignored (does not create phantom row)
    assert.deepEqual(decodeColumn("Alice\nBob\n").values, ["Alice", "Bob"]);

    // Unclosed quote returns error
    const bad = decodeColumn('"Unclosed line');
    assert.ok(bad.error);
  });

  it("replaces only the target field on single-column paste and supports header redirect", () => {
    const keys = ["recipient_name", "program", "date"];
    let state = createDatasetState(keys);
    state = datasetReducer(state, {
      type: "SET_FIELD_TEXT",
      fieldKey: "program",
      text: "Data Science\nWeb Dev",
    });

    // Single-column paste into recipient_name leaves program untouched
    state = datasetReducer(state, {
      type: "PASTE_INTO_FIELD",
      targetFieldKey: "recipient_name",
      rawText: "Alice\nBob",
    });
    assert.deepEqual(state.fields.recipient_name, ["Alice", "Bob"]);
    assert.deepEqual(state.fields.program, ["Data Science", "Web Dev"]);

    // Single-column paste with matching header redirects to date
    state = datasetReducer(state, {
      type: "PASTE_INTO_FIELD",
      targetFieldKey: "recipient_name",
      rawText: "Date\n2026-12-25\n2026-12-26",
    });
    assert.deepEqual(state.fields.date, ["2026-12-25", "2026-12-26"]);
    assert.deepEqual(state.fields.recipient_name, ["Alice", "Bob"]);
  });

  it("distributes multi-column header CSV by normalized name and maps unmatched headers in displayed order with notice", () => {
    const keys = ["recipient_name", "program", "date"];
    const result = distributeDatasetInput({
      rawText:
        "Recipient Name,Track,Issued On\nAlice,AI,2026-01-01\nBob,Cloud,2026-01-02",
      orderedFieldKeys: keys,
      targetFieldKey: "recipient_name",
    });

    assert.equal(result.ok, true);
    assert.equal(result.replacedAllFields, true);
    assert.deepEqual(result.fields, {
      recipient_name: ["Alice", "Bob"],
      program: ["AI", "Cloud"],
      date: ["2026-01-01", "2026-01-02"],
    });
    assert.ok(
      result.notices.some(
        (n) =>
          n.code === "UNMATCHED_HEADERS_MAPPED" &&
          n.message.includes("Track") &&
          n.message.includes("Issued On"),
      ),
    );
  });

  it("rejects duplicate headers matching the same placeholder key without modifying state", () => {
    const keys = ["recipient_name", "program"];
    const result = distributeDatasetInput({
      rawText: "recipient_name,Recipient Name\nAlice,Bob",
      orderedFieldKeys: keys,
    });
    assert.equal(result.ok, false);
    assert.ok(result.error?.toLowerCase().includes("duplicate"));
  });

  it("distributes headerless multi-column paste target-first then other fields in displayed order", () => {
    const keys = ["recipient_name", "program", "date"];
    // Paste into middle field `program`: col0 -> program, col1 -> recipient_name, col2 -> date
    const result = distributeDatasetInput({
      rawText: "Web Dev,Alice,2026-12-25\nAI,Bob,2026-12-26",
      orderedFieldKeys: keys,
      targetFieldKey: "program",
    });
    assert.equal(result.ok, true);
    assert.deepEqual(result.fields, {
      program: ["Web Dev", "AI"],
      recipient_name: ["Alice", "Bob"],
      date: ["2026-12-25", "2026-12-26"],
    });
  });

  it("rejects extra columns leaving existing fields untouched, sets distributionError, and supports one-step undo", () => {
    const keys = ["recipient_name", "program"];
    let state = createDatasetState(keys);

    state = datasetReducer(state, {
      type: "PASTE_INTO_FIELD",
      targetFieldKey: "recipient_name",
      rawText: "Alice,Design\nBob,Engineering",
    });
    assert.equal(validateDatasetState(state).valid, true);

    // Extra 3rd column rejected unchanged and sets blocking distributionError
    const rejected = datasetReducer(state, {
      type: "PASTE_INTO_FIELD",
      targetFieldKey: "recipient_name",
      rawText: "Carol,Math,ExtraColumn",
    });
    assert.deepEqual(rejected.fields.recipient_name, ["Alice", "Bob"]);
    assert.ok(rejected.distributionError);
    assert.equal(validateDatasetState(rejected).valid, false);

    // Replacing with valid 2-column paste clears error and creates undo snapshot
    const replaced = datasetReducer(rejected, {
      type: "PASTE_INTO_FIELD",
      targetFieldKey: "recipient_name",
      rawText: "Carol,Math",
    });
    assert.equal(replaced.distributionError, null);
    assert.deepEqual(replaced.fields.recipient_name, ["Carol"]);
    assert.ok(replaced.undoSnapshot);

    // Undo restores Alice & Bob
    const undone = datasetReducer(replaced, { type: "UNDO_DISTRIBUTION" });
    assert.deepEqual(undone.fields.recipient_name, ["Alice", "Bob"]);
    assert.equal(undone.undoSnapshot, null);
  });

  it("leaves unfilled fields empty on fewer-column paste and blocks validation identifying affected fields", () => {
    const keys = ["recipient_name", "program", "date"];
    let state = createDatasetState(keys);
    state = datasetReducer(state, {
      type: "PASTE_INTO_FIELD",
      targetFieldKey: "recipient_name",
      rawText: "Alice,Design\nBob,Engineering",
    });

    assert.deepEqual(state.fields.date, []);
    const validation = validateDatasetState(state);
    assert.equal(validation.valid, false);
    assert.ok(
      validation.errors.some(
        (e) => e.code === "MISSING_FIELD_VALUES" && e.fieldKey === "date",
      ),
    );
  });

  it("reports unequal row counts on manual edit and reconciles placeholder changes without positional remapping", () => {
    const keys = ["recipient_name", "program"];
    let state = createDatasetState(keys);
    state = datasetReducer(state, {
      type: "PASTE_INTO_FIELD",
      targetFieldKey: "recipient_name",
      rawText: "Alice,Design\nBob,Engineering",
    });

    // Manual edit makes recipient_name have 3 rows while program has 2
    state = datasetReducer(state, {
      type: "SET_FIELD_TEXT",
      fieldKey: "recipient_name",
      text: "Alice\nBob\nCarol",
    });
    const mismatch = validateDatasetState(state);
    assert.equal(mismatch.valid, false);
    assert.ok(mismatch.errors.some((e) => e.code === "UNEQUAL_ROW_COUNTS"));
    assert.equal(getActivePreviewRow(state), null);

    // Fix row count -> valid & preview row active
    state = datasetReducer(state, {
      type: "SET_FIELD_TEXT",
      fieldKey: "program",
      text: "Design\nEngineering\nProduct",
    });
    assert.equal(validateDatasetState(state).valid, true);
    assert.deepEqual(getActivePreviewRow(state), {
      recipient_name: "Alice",
      program: "Design",
    });

    // Rename `program` -> `track`: old values NOT positionally remapped, warning shown
    const reconciled = reconcileFieldKeys(state, ["recipient_name", "track"]);
    assert.deepEqual(reconciled.fields.recipient_name, [
      "Alice",
      "Bob",
      "Carol",
    ]);
    assert.deepEqual(reconciled.fields.track, []);
    assert.ok(reconciled.syncWarning);
    assert.equal(validateDatasetState(reconciled).valid, false);
  });

  it("handles zero-placeholder fallback upload grid and serializes canonical CSV accepted by server validator", () => {
    // 1. Placeholder canonical CSV round-trip
    let state = createDatasetState(["recipient_name", "program"]);
    state = datasetReducer(state, {
      type: "PASTE_INTO_FIELD",
      targetFieldKey: "recipient_name",
      rawText: 'recipient_name,program\n"Smith, Jane","Web\nEngineering"\nBob,Design',
    });

    const canonical = serializeDatasetToCanonicalCsv(state);
    assert.ok(canonical);
    const parsedBack = parseDatasetText(canonical.csvText, {
      source: "csv",
      delimiter: "comma",
      hasHeaderRow: true,
    });
    const serverVal = validateDataset(parsedBack, {
      placeholderKeys: ["recipient_name", "program"],
      columnMapping: suggestColumnMapping(
        ["recipient_name", "program"],
        parsedBack.headers,
      ),
    });
    assert.equal(serverVal.valid, true);
    assert.equal(parsedBack.rows[0].values.recipient_name, "Smith, Jane");
    assert.equal(parsedBack.rows[0].values.program, "Web\nEngineering");

    // 2. Zero-placeholder fallback grid
    let zeroState = createDatasetState([]);
    zeroState = datasetReducer(zeroState, {
      type: "UPLOAD_FILE_TEXT",
      name: "names.csv",
      rawText: "file_slug,note\nalpha,ok\nbeta,ok",
      source: "csv",
      delimiter: "comma",
      hasHeaderRow: true,
    });
    assert.equal(validateDatasetState(zeroState).valid, true);
    const zeroCanonical = serializeDatasetToCanonicalCsv(zeroState, [1]);
    assert.ok(zeroCanonical);
    assert.equal(zeroCanonical.rowCount, 1);
    assert.deepEqual(zeroCanonical.headers, ["file_slug", "note"]);
    assert.ok(zeroCanonical.csvText.includes("beta,ok"));
  });
});
