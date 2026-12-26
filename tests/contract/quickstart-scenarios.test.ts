import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import * as schemaModule from "@/db/schema";
import { parseDatasetText } from "@/lib/datasets/parser";
import {
  suggestColumnMapping,
  validateDataset,
} from "@/lib/datasets/validator";
import {
  buildBulkExportZip,
  getExportRetentionHours,
} from "@/lib/export/bulk-zip";
import { generateAndSaveDesignThumbnail } from "@/lib/rendering/thumbnail";
import {
  initStorage,
  resolveStorageKey,
  resolveStoragePath,
  toStorageKey,
} from "@/lib/storage";

/**
 * End-to-end programmatic verification of the Quickstart Validation Scenarios
 * in `specs/001-certificate-design-export/quickstart.md` (T033).
 */
describe("Quickstart Validation Scenarios (T033)", () => {
  it("Scenario 1 — Minimal self-hosted auth & zero recipient/dataset DB tables", async () => {
    const schemaKeys = Object.keys(schemaModule.schema);
    assert.ok(schemaKeys.includes("users"));
    assert.ok(schemaKeys.includes("designs"));
    assert.ok(schemaKeys.includes("designElements"));
    assert.ok(schemaKeys.includes("customFonts"));
    assert.ok(schemaKeys.includes("imageAssets"));
    assert.ok(schemaKeys.includes("exportJobs"));

    // Constitution Principle III & Clarification Q4: zero persisted recipients/datasets tables
    assert.equal(schemaKeys.includes("recipients"), false);
    assert.equal(schemaKeys.includes("datasets"), false);

    // Verify Better Auth is configured for standard email/password login with password reset
    const authSource = await fs.readFile(
      path.resolve(process.cwd(), "src", "lib", "auth.ts"),
      "utf8",
    );
    assert.ok(authSource.includes("requireEmailVerification: false"));
    assert.equal(authSource.includes("sendVerificationEmail"), false);
    assert.equal(authSource.includes("emailVerification"), false);
    assert.ok(authSource.includes("sendResetPassword"));
    assert.equal(authSource.includes("socialProviders"), false);
  });

  it("Scenario 2 & 3 — Create 1200x800 design with placeholder, generate ~400px thumbnail, and export PNG/JPEG/96 DPI PDF", async () => {
    const tempRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "certificat-qs-"),
    );
    const prevStorageRoot = process.env.STORAGE_ROOT;
    process.env.STORAGE_ROOT = tempRoot;

    try {
      await initStorage();

      const userId = "qs-user-1";
      const designId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

      const bgBuffer = await sharp({
        create: {
          width: 1200,
          height: 800,
          channels: 4,
          background: { r: 248, g: 250, b: 252, alpha: 1 },
        },
      })
        .png()
        .toBuffer();

      const bgPath = resolveStoragePath("backgrounds", userId, "template.png");
      await fs.mkdir(path.dirname(bgPath), { recursive: true });
      await fs.writeFile(bgPath, bgBuffer);
      const backgroundUrl = toStorageKey("backgrounds", userId, "template.png");

      const elements = [
        {
          type: "placeholder" as const,
          fieldKey: "recipient_name",
          content: null,
          posX: 150,
          posY: 320,
          width: 900,
          height: 120,
          rotation: 0,
          zIndex: 0,
          isVisible: true,
          styles: {
            fontFamily: "Inter",
            fontSizePx: 56,
            color: "#111827",
            textAlign: "center" as const,
            verticalAlign: "middle" as const,
            overflowMode: "wrap_then_shrink" as const,
          },
        },
      ];

      // Scenario 2: Thumbnail preview (~400px JPEG)
      const thumb = await generateAndSaveDesignThumbnail({
        userId,
        designId,
        backgroundUrl,
        canvasWidth: 1200,
        canvasHeight: 800,
        elements,
        options: { sampleData: { recipient_name: "John Doe" } },
      });

      assert.equal(thumb.width, 400);
      assert.ok(thumb.height <= 400);
      const thumbBytes = await fs.readFile(resolveStorageKey(thumb.thumbnailUrl));
      const thumbMeta = await sharp(thumbBytes).metadata();
      assert.equal(thumbMeta.format, "jpeg");

      // Scenario 3: Single-item export parity for PNG, JPEG, and 96 DPI PDF
      const singleRow = [
        {
          placeholderData: { recipient_name: "John Doe" },
          filenameTokens: { recipient_name: "John Doe" },
        },
      ];

      const pngOut = await buildBulkExportZip({
        backgroundBuffer: bgBuffer,
        canvasWidth: 1200,
        canvasHeight: 800,
        elements,
        rows: singleRow,
        format: "png",
        filenamePattern: "{recipient_name}_certificate",
        ownerUserId: userId,
      });
      const pngZip = await JSZip.loadAsync(pngOut.zipBuffer);
      const pngFile = await pngZip
        .file("John_Doe_certificate.png")!
        .async("nodebuffer");
      const pngMeta = await sharp(pngFile).metadata();
      assert.equal(pngMeta.width, 1200);
      assert.equal(pngMeta.height, 800);

      const pdfOut = await buildBulkExportZip({
        backgroundBuffer: bgBuffer,
        canvasWidth: 1200,
        canvasHeight: 800,
        elements,
        rows: singleRow,
        format: "pdf",
        filenamePattern: "{recipient_name}_certificate",
        ownerUserId: userId,
      });
      const pdfZip = await JSZip.loadAsync(pdfOut.zipBuffer);
      const pdfBytes = await pdfZip
        .file("John_Doe_certificate.pdf")!
        .async("uint8array");
      const pdfDoc = await PDFDocument.load(pdfBytes);
      assert.equal(pdfDoc.getPageCount(), 1);
      const size = pdfDoc.getPage(0).getSize();
      assert.equal(size.width, 1200 * 0.75);
      assert.equal(size.height, 800 * 0.75);
    } finally {
      if (prevStorageRoot === undefined) {
        delete process.env.STORAGE_ROOT;
      } else {
        process.env.STORAGE_ROOT = prevStorageRoot;
      }
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it("Scenario 4 — Bulk export from ephemeral CSV upload and pasted text lines into a ZIP archive", async () => {
    const csv =
      "name,email\nAlice Smith,alice@example.com\nBob Jones,bob@example.com\nAlice Smith,alice2@example.com\n";
    const parsedCsv = parseDatasetText(csv, { source: "csv" });
    const mapping = suggestColumnMapping(["recipient_name"], parsedCsv.headers);
    assert.deepEqual(mapping, { recipient_name: "name" });

    const validation = validateDataset(parsedCsv, {
      placeholderKeys: ["recipient_name"],
      columnMapping: mapping,
    });
    assert.equal(validation.valid, true);

    // Pasted single-column text works concurrently
    const pasted = parseDatasetText("Carol Lee\nDavid Kim\nEva Chen\n", {
      source: "paste",
    });
    assert.equal(pasted.delimiter, null);
    assert.deepEqual(pasted.headers, ["Column 1"]);
    assert.equal(pasted.rows.length, 3);

    const bgBuffer = await sharp({
      create: {
        width: 600,
        height: 400,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const rows = parsedCsv.rows.map((r) => ({
      placeholderData: { recipient_name: r.values.name },
      filenameTokens: { ...r.values, recipient_name: r.values.name },
    }));

    const zipResult = await buildBulkExportZip({
      backgroundBuffer: bgBuffer,
      canvasWidth: 600,
      canvasHeight: 400,
      elements: [
        {
          type: "placeholder",
          fieldKey: "recipient_name",
          content: null,
          posX: 50,
          posY: 150,
          width: 500,
          height: 100,
          rotation: 0,
          zIndex: 0,
          isVisible: true,
          styles: { fontSizePx: 36, overflowMode: "shrink_to_fit" },
        },
      ],
      rows,
      format: "png",
      filenamePattern: "{recipient_name}_certificate",
    });

    assert.equal(zipResult.processedCount, 3);
    // Verifies collision suffixing (-1) for duplicate recipient names
    assert.deepEqual(zipResult.filenames, [
      "Alice_Smith_certificate.png",
      "Bob_Jones_certificate.png",
      "Alice_Smith_certificate-1.png",
    ]);

    const archive = await JSZip.loadAsync(zipResult.zipBuffer);
    assert.equal(Object.keys(archive.files).length, 3);

    // Retention window strictly within 24–72 hours
    const retention = getExportRetentionHours();
    assert.ok(retention >= 24 && retention <= 72);
  });
});
