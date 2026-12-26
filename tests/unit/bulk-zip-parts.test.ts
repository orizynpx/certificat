import assert from "node:assert/strict";
import { describe, it } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import {
  buildArchiveDownloadFilename,
  buildArchiveStorageFilename,
  buildExportDownloadUrls,
  resolveExportArchiveUrls,
} from "@/lib/export/archives";
import {
  buildBulkExportZip,
  buildBulkExportZipParts,
  type BuildBulkZipPart,
} from "@/lib/export/bulk-zip";

const ROWS = ["Alice", "Bob", "Alice", "Carol", "Alice"].map((name) => ({
  placeholderData: { recipient_name: name },
  filenameTokens: { recipient_name: name },
}));

const ELEMENTS = [
  {
    type: "placeholder" as const,
    fieldKey: "recipient_name",
    content: null,
    posX: 40,
    posY: 150,
    width: 520,
    height: 100,
    rotation: 0,
    zIndex: 0,
    isVisible: true,
    styles: { fontSizePx: 42, overflowMode: "shrink_to_fit" as const },
  },
];

async function makeBackground(): Promise<Buffer> {
  return sharp({
    create: {
      width: 600,
      height: 400,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

describe("Multi-part bulk export ZIP splitting", () => {
  it("splits large exports into sequential parts while keeping filenames unique and contiguous", async () => {
    const backgroundBuffer = await makeBackground();

    // Baseline: with a high limit everything fits in one archive.
    const baselineParts: BuildBulkZipPart[] = [];
    const baseline = await buildBulkExportZipParts({
      backgroundBuffer,
      canvasWidth: 600,
      canvasHeight: 400,
      elements: ELEMENTS,
      rows: ROWS,
      format: "png",
      filenamePattern: "{recipient_name}",
      maxZipPartBytes: 1_000_000_000,
      onPartReady: (part) => {
        baselineParts.push(part);
      },
    });

    assert.equal(baseline.parts.length, 1);
    assert.equal(baselineParts.length, 1);
    assert.equal(baseline.processedCount, ROWS.length);

    const baselineZip = await JSZip.loadAsync(baselineParts[0].zipBuffer);
    let maxEntryBytes = 0;
    for (const name of Object.keys(baselineZip.files)) {
      const entryBytes = await baselineZip.files[name].async("nodebuffer");
      maxEntryBytes = Math.max(maxEntryBytes, entryBytes.byteLength);
    }
    assert.ok(maxEntryBytes > 0);

    // Force splitting by setting a part limit smaller than the whole archive.
    const emittedParts: BuildBulkZipPart[] = [];
    const splitResult = await buildBulkExportZipParts({
      backgroundBuffer,
      canvasWidth: 600,
      canvasHeight: 400,
      elements: ELEMENTS,
      rows: ROWS,
      format: "png",
      filenamePattern: "{recipient_name}",
      maxZipPartBytes: maxEntryBytes + 512,
      onPartReady: (part) => {
        emittedParts.push(part);
      },
    });

    assert.ok(
      splitResult.parts.length >= 2,
      `Expected multiple parts, got ${splitResult.parts.length}`,
    );
    assert.equal(emittedParts.length, splitResult.parts.length);
    assert.equal(splitResult.processedCount, ROWS.length);
    assert.deepEqual(splitResult.filenames, [
      "Alice.png",
      "Bob.png",
      "Alice-1.png",
      "Carol.png",
      "Alice-2.png",
    ]);

    let expectedStartRow = 0;
    let totalRows = 0;
    const partitionFilenames: string[] = [];

    for (let index = 0; index < emittedParts.length; index += 1) {
      const part = emittedParts[index];
      const summary = splitResult.parts[index];

      assert.equal(part.partNumber, index + 1);
      assert.equal(summary.partNumber, index + 1);
      assert.ok(part.rowCount > 0, "No part should be empty");
      assert.equal(part.startRowIndex, expectedStartRow);
      assert.equal(part.rowCount, part.endRowIndex - part.startRowIndex);
      assert.equal(part.byteLength, part.zipBuffer.byteLength);
      assert.deepEqual(summary.filenames, part.filenames);

      const zip = await JSZip.loadAsync(part.zipBuffer);
      assert.deepEqual(
        Object.keys(zip.files).sort(),
        [...part.filenames].sort(),
      );
      assert.equal(Object.keys(zip.files).length, part.rowCount);

      partitionFilenames.push(...part.filenames);
      expectedStartRow = part.endRowIndex;
      totalRows += part.rowCount;
    }

    assert.equal(expectedStartRow, ROWS.length);
    assert.equal(totalRows, ROWS.length);
    assert.deepEqual(partitionFilenames, splitResult.filenames);
  });

  it("throws from the single-archive wrapper rather than silently truncating multi-part exports", async () => {
    const backgroundBuffer = await makeBackground();
    await assert.rejects(
      () =>
        buildBulkExportZip({
          backgroundBuffer,
          canvasWidth: 600,
          canvasHeight: 400,
          elements: ELEMENTS,
          rows: ROWS,
          format: "png",
          filenamePattern: "{recipient_name}",
          maxZipPartBytes: 1,
        }),
      /use buildBulkExportZipParts/,
    );
  });

  it("builds stable archive filenames, download URLs, and backwards-compatible legacy fallbacks", () => {
    assert.deepEqual(
      resolveExportArchiveUrls({
        archiveUrl: "exports/u/job.zip",
        archiveUrls: null,
      }),
      ["exports/u/job.zip"],
    );
    assert.deepEqual(
      resolveExportArchiveUrls({
        archiveUrl: "exports/u/job.zip",
        archiveUrls: [
          "exports/u/job.zip",
          "exports/u/job-part-2.zip",
        ],
      }),
      ["exports/u/job.zip", "exports/u/job-part-2.zip"],
    );
    assert.deepEqual(resolveExportArchiveUrls({}), []);

    assert.equal(buildArchiveStorageFilename("job-id", 1), "job-id.zip");
    assert.equal(
      buildArchiveStorageFilename("job-id", 2),
      "job-id-part-2.zip",
    );
    assert.equal(
      buildArchiveDownloadFilename("job-id", 1, 1),
      "certificat-export-job-id.zip",
    );
    assert.equal(
      buildArchiveDownloadFilename("job-id", 2, 3),
      "certificat-export-job-id-part-2.zip",
    );

    assert.deepEqual(buildExportDownloadUrls("job-id", ["a.zip"]), [
      "/api/exports/job-id/download",
    ]);
    assert.deepEqual(
      buildExportDownloadUrls("job-id", ["a.zip", "b.zip"]),
      [
        "/api/exports/job-id/download?part=1",
        "/api/exports/job-id/download?part=2",
      ],
    );
    assert.deepEqual(buildExportDownloadUrls("job-id", []), []);
  });
});
