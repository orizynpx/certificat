import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import sharp from "sharp";
import {
  buildBulkExportZip,
  ExportAbortedError,
} from "@/lib/export/bulk-zip";
import { initStorage, resolveStoragePath } from "@/lib/storage";
import {
  abortActiveExportJob,
  abortActiveExportsForDesign,
  DATASET_DELETED_EXPORT_REASON,
  DESIGN_DELETED_EXPORT_REASON,
  getActiveExportJobCount,
  registerActiveExportJob,
  removeExportArtifactsForJobs,
} from "@/server/workers/export-abort";

async function fileExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

describe("Mid-export deletion abort & artifact cleanup (FR-060, T032)", () => {
  it("immediately aborts in-flight bulk export jobs when their design is deleted mid-run", async () => {
    const bgBuffer = await sharp({
      create: {
        width: 400,
        height: 300,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const jobId = "11111111-1111-4111-8111-111111111111";
    const designId = "22222222-2222-4222-8222-222222222222";
    const userId = "user-abort-1";

    const handle = registerActiveExportJob(jobId, designId, userId);
    const rows = Array.from({ length: 10 }, (_, idx) => ({
      placeholderData: { recipient_name: `Recipient ${idx + 1}` },
      filenameTokens: { recipient_name: `Recipient ${idx + 1}` },
    }));

    let processedBeforeAbort = 0;

    try {
      await assert.rejects(
        () =>
          buildBulkExportZip({
            backgroundBuffer: bgBuffer,
            canvasWidth: 400,
            canvasHeight: 300,
            elements: [
              {
                type: "placeholder",
                fieldKey: "recipient_name",
                content: null,
                posX: 20,
                posY: 100,
                width: 360,
                height: 80,
                rotation: 0,
                zIndex: 0,
                isVisible: true,
                styles: { fontSizePx: 28, overflowMode: "shrink_to_fit" },
              },
            ],
            rows,
            format: "png",
            filenamePattern: "{recipient_name}",
            ownerUserId: userId,
            shouldAbort: () => handle.isAborted(),
            onRowProcessed: (count) => {
              processedBeforeAbort = count;
              if (count === 2) {
                // Simulate design deletion while export is actively processing row 2
                const aborted = abortActiveExportsForDesign(
                  designId,
                  DESIGN_DELETED_EXPORT_REASON,
                  userId,
                );
                assert.deepEqual(aborted, [jobId]);
              }
            },
          }),
        ExportAbortedError,
      );

      assert.equal(processedBeforeAbort, 2);
      assert.equal(handle.isAborted(), true);
      assert.equal(handle.getReason(), DESIGN_DELETED_EXPORT_REASON);
    } finally {
      handle.unregister();
    }

    assert.equal(getActiveExportJobCount(), 0);
  });

  it("aborts a specific job when its ephemeral dataset is removed and cleans up generated/temp files", async () => {
    const tempRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "certificat-abort-"),
    );
    const prevStorageRoot = process.env.STORAGE_ROOT;
    process.env.STORAGE_ROOT = tempRoot;

    try {
      await initStorage();

      const jobA = "33333333-3333-4333-8333-333333333333";
      const jobB = "44444444-4444-4444-8444-444444444444";
      const designId = "55555555-5555-4555-8555-555555555555";
      const userId = "user-abort-2";

      const handleA = registerActiveExportJob(jobA, designId, userId);
      const handleB = registerActiveExportJob(jobB, designId, userId);

      try {
        // Cross-user abort attempt must be ignored
        assert.equal(
          abortActiveExportJob(jobA, DATASET_DELETED_EXPORT_REASON, "other-user"),
          false,
        );
        assert.equal(handleA.isAborted(), false);

        // Owning user aborts jobA only; jobB remains untouched
        assert.equal(
          abortActiveExportJob(jobA, DATASET_DELETED_EXPORT_REASON, userId),
          true,
        );
        assert.equal(handleA.isAborted(), true);
        assert.equal(handleA.getReason(), DATASET_DELETED_EXPORT_REASON);
        assert.equal(handleB.isAborted(), false);

        const jobAZip = resolveStoragePath("exports", userId, `${jobA}.zip`);
        const jobATmp = resolveStoragePath(
          "exports",
          userId,
          `${jobA}.zip.1234.999.tmp`,
        );
        const jobAPart2Zip = resolveStoragePath(
          "exports",
          userId,
          `${jobA}-part-2.zip`,
        );
        const jobAPart2Tmp = resolveStoragePath(
          "exports",
          userId,
          `${jobA}-part-2.zip.1234.999.tmp`,
        );
        const jobBZip = resolveStoragePath("exports", userId, `${jobB}.zip`);

        await fs.mkdir(path.dirname(jobAZip), { recursive: true });
        await fs.writeFile(jobAZip, Buffer.from("zip-a"));
        await fs.writeFile(jobATmp, Buffer.from("tmp-a"));
        await fs.writeFile(jobAPart2Zip, Buffer.from("zip-a-part-2"));
        await fs.writeFile(jobAPart2Tmp, Buffer.from("tmp-a-part-2"));
        await fs.writeFile(jobBZip, Buffer.from("zip-b"));

        const removed = await removeExportArtifactsForJobs(userId, [jobA]);
        assert.equal(removed.length, 4);
        assert.equal(await fileExists(jobAZip), false);
        assert.equal(await fileExists(jobATmp), false);
        assert.equal(await fileExists(jobAPart2Zip), false);
        assert.equal(await fileExists(jobAPart2Tmp), false);
        assert.equal(await fileExists(jobBZip), true);
      } finally {
        handleA.unregister();
        handleB.unregister();
      }
    } finally {
      if (prevStorageRoot === undefined) {
        delete process.env.STORAGE_ROOT;
      } else {
        process.env.STORAGE_ROOT = prevStorageRoot;
      }
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });
});
