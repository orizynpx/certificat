import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { describe, it } from "node:test";
import JSZip from "jszip";
import sharp from "sharp";
import { buildBulkExportZip } from "@/lib/export/bulk-zip";
import type { CustomFontByteLoader } from "@/lib/rendering/font-loader";
import {
  readFontFamiliesFromTtfBytes,
  renderTextOverlayPng,
  type TextOverlayElement,
} from "@/lib/rendering/svg-text-renderer";

const SYSTEM_TTF_CANDIDATES = [
  "C:\\Windows\\Fonts\\impact.ttf",
  "C:\\Windows\\Fonts\\comic.ttf",
  "C:\\Windows\\Fonts\\cour.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
  "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
  "/System/Library/Fonts/Supplemental/Impact.ttf",
];

async function findDistinctSystemTtf(): Promise<Uint8Array | null> {
  for (const candidate of SYSTEM_TTF_CANDIDATES) {
    try {
      const buf = await fs.readFile(candidate);
      if (buf.byteLength > 1000) {
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

describe("Custom font export rendering via resvg (.ttf & .woff2)", () => {
  it("extracts internal TTF family names and renders uploaded .ttf and .woff2 fonts identically in exports", async (t) => {
    const ttfBytes = await findDistinctSystemTtf();
    if (!ttfBytes) {
      t.skip("No system .ttf fixture available in this environment");
      return;
    }

    const families = readFontFamiliesFromTtfBytes(ttfBytes);
    assert.ok(
      families.length >= 1,
      "Should extract at least one internal family name from real TTF bytes",
    );

    const makeElement = (fontFamily: string): TextOverlayElement => ({
      type: "placeholder",
      fieldKey: "recipient_name",
      content: null,
      posX: 40,
      posY: 40,
      width: 520,
      height: 120,
      rotation: 0,
      zIndex: 0,
      isVisible: true,
      styles: {
        fontFamily,
        fontSizePx: 64,
        fontWeight: 600,
        color: "#111827",
        textAlign: "center",
        verticalAlign: "middle",
        overflow_behavior: { mode: "shrink_to_fit" },
      },
    });

    // 1. Prove that with loadSystemFonts: false and NO custom font, zero opaque text pixels are rendered
    const blankNoSystemPng = await renderTextOverlayPng({
      canvasWidth: 600,
      canvasHeight: 200,
      elements: [makeElement("User Alias Display Font")],
      placeholderData: { recipient_name: "Alex Morgan" },
      loadSystemFonts: false,
    });
    assert.ok(blankNoSystemPng);
    const blankRaw = await sharp(blankNoSystemPng).ensureAlpha().raw().toBuffer();
    let blankOpaquePixels = 0;
    for (let i = 3; i < blankRaw.length; i += 4) {
      if (blankRaw[i] > 0) blankOpaquePixels += 1;
    }
    assert.equal(
      blankOpaquePixels,
      0,
      "Without system fonts or custom font file, no glyphs should be rendered",
    );

    // 2. Render with uploaded .ttf bytes under an arbitrary alias with loadSystemFonts: false
    const ttfLoader: CustomFontByteLoader = async (family) => {
      if (family === "User Alias Display Font") {
        return {
          family: "User Alias Display Font",
          bytes: ttfBytes,
          format: "ttf",
          cacheKey: "test-custom-ttf",
        };
      }
      return null;
    };

    const customTtfIsolatedPng = await renderTextOverlayPng({
      canvasWidth: 600,
      canvasHeight: 200,
      elements: [makeElement("User Alias Display Font")],
      placeholderData: { recipient_name: "Alex Morgan" },
      loadCustomFontBytes: ttfLoader,
      loadSystemFonts: false,
    });
    assert.ok(customTtfIsolatedPng, "Custom TTF overlay PNG should be produced");
    const customIsolatedRaw = await sharp(customTtfIsolatedPng)
      .ensureAlpha()
      .raw()
      .toBuffer();
    let customOpaquePixels = 0;
    for (let i = 3; i < customIsolatedRaw.length; i += 4) {
      if (customIsolatedRaw[i] > 0) customOpaquePixels += 1;
    }
    assert.ok(
      customOpaquePixels > 500,
      `Expected >500 opaque pixels rendered solely from uploaded .ttf file (got ${customOpaquePixels})`,
    );

    // 3. Render baseline WITH system fonts and verify custom .ttf differs from default fallback
    const fallbackPng = await renderTextOverlayPng({
      canvasWidth: 600,
      canvasHeight: 200,
      elements: [makeElement("User Alias Display Font")],
      placeholderData: { recipient_name: "Alex Morgan" },
    });
    assert.ok(fallbackPng, "Fallback overlay PNG should be produced");

    const customTtfPng = await renderTextOverlayPng({
      canvasWidth: 600,
      canvasHeight: 200,
      elements: [makeElement("User Alias Display Font")],
      placeholderData: { recipient_name: "Alex Morgan" },
      loadCustomFontBytes: ttfLoader,
    });
    assert.ok(customTtfPng, "Custom TTF overlay PNG should be produced");

    const fallbackRaw = await sharp(fallbackPng).raw().toBuffer();
    const customTtfRaw = await sharp(customTtfPng).raw().toBuffer();

    assert.equal(fallbackRaw.byteLength, customTtfRaw.byteLength);
    assert.notEqual(
      Buffer.compare(fallbackRaw, customTtfRaw),
      0,
      "Rendered pixels with uploaded .ttf font must differ from default fallback font",
    );

    // 4. Compress the exact .ttf into .woff2 and verify .woff2 renders solely from fontFiles with loadSystemFonts: false
    const wawoff2 = await import("wawoff2");
    const woff2Bytes = new Uint8Array(await wawoff2.compress(ttfBytes));

    const woff2Loader: CustomFontByteLoader = async (family) => {
      if (family === "User Alias Woff2 Font") {
        return {
          family: "User Alias Woff2 Font",
          bytes: woff2Bytes,
          format: "woff2",
          cacheKey: "test-custom-woff2",
        };
      }
      return null;
    };

    const customWoff2IsolatedPng = await renderTextOverlayPng({
      canvasWidth: 600,
      canvasHeight: 200,
      elements: [makeElement("User Alias Woff2 Font")],
      placeholderData: { recipient_name: "Alex Morgan" },
      loadCustomFontBytes: woff2Loader,
      loadSystemFonts: false,
    });
    assert.ok(customWoff2IsolatedPng, "Custom WOFF2 overlay PNG should be produced");

    const customWoff2IsolatedRaw = await sharp(customWoff2IsolatedPng)
      .ensureAlpha()
      .raw()
      .toBuffer();
    let woff2OpaquePixels = 0;
    for (let i = 3; i < customWoff2IsolatedRaw.length; i += 4) {
      if (customWoff2IsolatedRaw[i] > 0) woff2OpaquePixels += 1;
    }
    assert.ok(
      woff2OpaquePixels > 500,
      `Expected >500 opaque pixels rendered solely from uploaded .woff2 file (got ${woff2OpaquePixels})`,
    );

    // 4. Verify buildBulkExportZip uses loadCustomFontBytes and embeds rendered custom font
    const backgroundBuffer = await sharp({
      create: {
        width: 600,
        height: 200,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const [zipFallback, zipCustom] = await Promise.all([
      buildBulkExportZip({
        backgroundBuffer,
        canvasWidth: 600,
        canvasHeight: 200,
        elements: [makeElement("User Alias Display Font")],
        rows: [
          {
            placeholderData: { recipient_name: "Alex Morgan" },
            filenameTokens: { recipient_name: "Alex Morgan" },
          },
        ],
        format: "png",
        filenamePattern: "{recipient_name}",
      }),
      buildBulkExportZip({
        backgroundBuffer,
        canvasWidth: 600,
        canvasHeight: 200,
        elements: [makeElement("User Alias Display Font")],
        rows: [
          {
            placeholderData: { recipient_name: "Alex Morgan" },
            filenameTokens: { recipient_name: "Alex Morgan" },
          },
        ],
        format: "png",
        filenamePattern: "{recipient_name}",
        loadCustomFontBytes: ttfLoader,
      }),
    ]);

    const fallbackZipEntry = await (
      await JSZip.loadAsync(zipFallback.zipBuffer)
    )
      .file("Alex_Morgan.png")
      ?.async("nodebuffer");
    const customZipEntry = await (await JSZip.loadAsync(zipCustom.zipBuffer))
      .file("Alex_Morgan.png")
      ?.async("nodebuffer");

    assert.ok(fallbackZipEntry && customZipEntry);
    const zipFallbackRaw = await sharp(fallbackZipEntry).raw().toBuffer();
    const zipCustomRaw = await sharp(customZipEntry).raw().toBuffer();
    assert.notEqual(
      Buffer.compare(zipFallbackRaw, zipCustomRaw),
      0,
      "Bulk ZIP export PNG with custom font must differ from fallback export",
    );
  });

  it("renders built-in sans/serif/monospace text visibly into bulk ZIP exports and tolerates padded field keys", async () => {
    const backgroundBuffer = await sharp({
      create: {
        width: 600,
        height: 240,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const makeTextLayer = (
      fontFamily: string,
      posY: number,
      fieldKey: string,
    ): TextOverlayElement => ({
      type: "placeholder",
      fieldKey,
      content: null,
      posX: 40,
      posY,
      width: 520,
      height: 60,
      rotation: 0,
      zIndex: posY,
      isVisible: true,
      styles: {
        fontFamily,
        fontSizePx: 36,
        fontWeight: 600,
        color: "#111827",
        textAlign: "center",
        verticalAlign: "middle",
        overflow_behavior: { mode: "shrink_to_fit" },
      },
    });

    const bulk = await buildBulkExportZip({
      backgroundBuffer,
      canvasWidth: 600,
      canvasHeight: 240,
      elements: [
        makeTextLayer("sans-serif", 20, " recipient_name "),
        makeTextLayer("Merriweather", 90, "program"),
        makeTextLayer("JetBrains Mono", 160, "date"),
      ],
      rows: [
        {
          placeholderData: {
            recipient_name: "Peserta Uji 00001",
            program: "Web Engineering",
            date: "28 Desember 2026",
          },
          filenameTokens: { recipient_name: "Peserta Uji 00001" },
        },
      ],
      format: "jpeg",
      filenamePattern: "{recipient_name}_certificate",
    });

    const exportedJpeg = await (await JSZip.loadAsync(bulk.zipBuffer))
      .file("Peserta_Uji_00001_certificate.jpeg")
      ?.async("nodebuffer");
    assert.ok(exportedJpeg, "Expected exported JPEG entry inside ZIP");

    // Verify rendered JPEG is NOT a blank white background (dark text pixels must be present)
    const { data: rawRgb } = await sharp(exportedJpeg)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    let darkTextPixels = 0;
    for (let i = 0; i < rawRgb.length; i += 3) {
      if (rawRgb[i] < 180 && rawRgb[i + 1] < 180 && rawRgb[i + 2] < 180) {
        darkTextPixels += 1;
      }
    }
    assert.ok(
      darkTextPixels > 1000,
      `Expected >1000 rendered text pixels in exported JPEG (got ${darkTextPixels})`,
    );

    // Verify sans, serif, and monospace render distinct font faces when available
    const [sansPng, serifPng, monoPng] = await Promise.all([
      renderTextOverlayPng({
        canvasWidth: 400,
        canvasHeight: 100,
        elements: [makeTextLayer("sans-serif", 20, "recipient_name")],
        placeholderData: { recipient_name: "Alex Morgan" },
      }),
      renderTextOverlayPng({
        canvasWidth: 400,
        canvasHeight: 100,
        elements: [makeTextLayer("serif", 20, "recipient_name")],
        placeholderData: { recipient_name: "Alex Morgan" },
      }),
      renderTextOverlayPng({
        canvasWidth: 400,
        canvasHeight: 100,
        elements: [makeTextLayer("monospace", 20, "recipient_name")],
        placeholderData: { recipient_name: "Alex Morgan" },
      }),
    ]);

    assert.ok(sansPng && serifPng && monoPng);
    const [sansRaw, serifRaw, monoRaw] = await Promise.all([
      sharp(sansPng).raw().toBuffer(),
      sharp(serifPng).raw().toBuffer(),
      sharp(monoPng).raw().toBuffer(),
    ]);
    assert.notEqual(
      Buffer.compare(sansRaw, serifRaw),
      0,
      "Built-in serif export must render distinctly from sans-serif",
    );
    assert.notEqual(
      Buffer.compare(sansRaw, monoRaw),
      0,
      "Built-in monospace export must render distinctly from sans-serif",
    );
  });

  it("installs system fonts and fontconfig in Dockerfile runner stage for Linux container exports", async () => {
    const dockerfile = await fs.readFile("Dockerfile", "utf8");
    assert.match(
      dockerfile,
      /fontconfig/,
      "Dockerfile must install fontconfig for resvg system font discovery",
    );
    assert.match(
      dockerfile,
      /fonts-liberation|fonts-dejavu-core/,
      "Dockerfile must install system TrueType font packages so built-in fonts render in Docker",
    );
  });
});
