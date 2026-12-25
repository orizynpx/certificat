import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import * as schemaModule from "@/db/schema";
import {
  createDatasetState,
  datasetReducer,
  serializeDatasetToCanonicalCsv,
} from "@/lib/datasets/dataset-state";
import { parseDatasetText } from "@/lib/datasets/parser";
import { suggestColumnMapping, validateDataset } from "@/lib/datasets/validator";

describe("Dataset export contract & ephemeral privacy guarantees (002 Phase 6, T028)", () => {
  it("round-trips canonical CSV output cleanly through existing server parser and validator", () => {
    let state = createDatasetState(["recipient_name", "course"]);
    state = datasetReducer(state, {
      type: "PASTE_INTO_FIELD",
      targetFieldKey: "recipient_name",
      rawText:
        'recipient_name|course\n"Morgan, Alex"|TypeScript\nBen "The Pro"|Next.js',
    });

    const payload = serializeDatasetToCanonicalCsv(state);
    assert.ok(payload);
    assert.deepEqual(payload.columnMapping, {
      recipient_name: "recipient_name",
      course: "course",
    });

    const reparsed = parseDatasetText(payload.csvText, {
      source: "paste",
      delimiter: "comma",
      hasHeaderRow: true,
    });
    const validation = validateDataset(reparsed, {
      placeholderKeys: ["recipient_name", "course"],
      columnMapping: suggestColumnMapping(
        ["recipient_name", "course"],
        reparsed.headers,
      ),
    });

    assert.equal(validation.valid, true);
    assert.equal(reparsed.rows.length, 2);
    assert.equal(reparsed.rows[0].values.recipient_name, "Morgan, Alex");
    assert.equal(reparsed.rows[1].values.recipient_name, 'Ben "The Pro"');
  });

  it("keeps zero-placeholder canonical grid filename tokens intact", () => {
    let state = createDatasetState([]);
    state = datasetReducer(state, {
      type: "UPLOAD_FILE_TEXT",
      name: "batch.csv",
      rawText: "code,label\n001,Alpha\n002,Beta",
      source: "csv",
      delimiter: "comma",
      hasHeaderRow: true,
    });

    const payload = serializeDatasetToCanonicalCsv(state);
    assert.ok(payload);
    const reparsed = parseDatasetText(payload.csvText, {
      source: "csv",
      delimiter: "comma",
      hasHeaderRow: true,
    });
    assert.deepEqual(reparsed.headers, ["code", "label"]);
    assert.equal(reparsed.rows[0].values.code, "001");
    assert.equal(reparsed.rows[1].values.label, "Beta");
  });

  it("ensures dataset client modules never persist recipient rows to DB or browser storage", async () => {
    const datasetFiles = [
      path.resolve(process.cwd(), "src", "lib", "datasets", "parser.ts"),
      path.resolve(process.cwd(), "src", "lib", "datasets", "column-codec.ts"),
      path.resolve(process.cwd(), "src", "lib", "datasets", "distribution.ts"),
      path.resolve(process.cwd(), "src", "lib", "datasets", "dataset-state.ts"),
      path.resolve(process.cwd(), "src", "components", "editor", "DatasetProvider.tsx"),
      path.resolve(process.cwd(), "src", "components", "editor", "PlaceholderDataFields.tsx"),
      path.resolve(process.cwd(), "src", "components", "editor", "DatasetPanel.tsx"),
      path.resolve(process.cwd(), "src", "components", "export", "ExportModal.tsx"),
    ];

    const forbiddenApis = [
      "localStorage",
      "sessionStorage",
      "indexedDB",
      "document.cookie",
      "@/db/client",
      "drizzle-orm",
    ];

    for (const filePath of datasetFiles) {
      const rawSource = await fs.readFile(filePath, "utf8");
      const codeWithoutComments = rawSource
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      for (const forbidden of forbiddenApis) {
        assert.equal(
          codeWithoutComments.includes(forbidden),
          false,
          `Dataset module ${path.basename(filePath)} must not reference ${forbidden}`,
        );
      }
    }
  });

  it("keeps database schema and export_jobs free of recipient rows or dataset tables", () => {
    const schemaKeys = Object.keys(schemaModule.schema);
    assert.equal(schemaKeys.includes("recipients"), false);
    assert.equal(schemaKeys.includes("datasets"), false);

    const exportJobCols = Object.keys(schemaModule.exportJobs);
    assert.equal(exportJobCols.includes("rowsData"), false);
    assert.equal(exportJobCols.includes("datasetText"), false);
    assert.equal(exportJobCols.includes("recipients"), false);
  });
});
