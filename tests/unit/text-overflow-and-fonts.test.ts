import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clearFontLoaderCache,
  findMissingGlyphs,
  measureTextWithFontFallback,
  resolveFontWithFallback,
  validateFontBuffer,
} from "@/lib/rendering/font-loader";
import {
  computeBoundingBoxAnchor,
  layoutTextWithOverflow,
  SUPPORTED_OVERFLOW_MODES,
} from "@/lib/rendering/overflow";
import { measureAndLayoutText } from "@/lib/rendering/text-measurement";

function buildSyntheticAsciiTtf(): Uint8Array {
  const startChar = 0x20;
  const endChar = 0x7e;
  const numGlyphs = endChar - startChar + 2;

  const head = new Uint8Array(54);
  new DataView(head.buffer).setUint16(18, 1000, false);

  const hhea = new Uint8Array(36);
  const hheaView = new DataView(hhea.buffer);
  hheaView.setInt16(4, 800, false);
  hheaView.setInt16(6, -200, false);
  hheaView.setUint16(34, numGlyphs, false);

  const maxp = new Uint8Array(6);
  const maxpView = new DataView(maxp.buffer);
  maxpView.setUint32(0, 0x00010000, false);
  maxpView.setUint16(4, numGlyphs, false);

  const hmtx = new Uint8Array(numGlyphs * 4);
  const hmtxView = new DataView(hmtx.buffer);
  hmtxView.setUint16(0, 500, false);
  for (let g = 1; g < numGlyphs; g += 1) {
    hmtxView.setUint16(g * 4, 600, false);
  }

  const segCountX2 = 4;
  const format4Len = 14 + segCountX2 * 4 + 2;
  const cmap = new Uint8Array(4 + 8 + format4Len);
  const cmapView = new DataView(cmap.buffer);
  cmapView.setUint16(2, 1, false);
  cmapView.setUint16(4, 3, false);
  cmapView.setUint16(6, 1, false);
  cmapView.setUint32(8, 12, false);

  const sub = 12;
  cmapView.setUint16(sub + 0, 4, false);
  cmapView.setUint16(sub + 2, format4Len, false);
  cmapView.setUint16(sub + 6, segCountX2, false);
  cmapView.setUint16(sub + 14, endChar, false);
  cmapView.setUint16(sub + 16, 0xffff, false);
  cmapView.setUint16(sub + 20, startChar, false);
  cmapView.setUint16(sub + 22, 0xffff, false);
  cmapView.setInt16(sub + 24, 1 - startChar, false);
  cmapView.setInt16(sub + 26, 1, false);

  const tables: Array<[string, Uint8Array]> = [
    ["cmap", cmap],
    ["head", head],
    ["hhea", hhea],
    ["hmtx", hmtx],
    ["maxp", maxp],
  ];

  const headerSize = 12 + tables.length * 16;
  let totalSize = headerSize;
  for (const [, buf] of tables) {
    totalSize += (buf.byteLength + 3) & ~3;
  }

  const out = new Uint8Array(totalSize);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, 0x00010000, false);
  outView.setUint16(4, tables.length, false);

  let cursor = headerSize;
  tables.forEach(([tag, buf], idx) => {
    const rec = 12 + idx * 16;
    for (let c = 0; c < 4; c += 1) {
      out[rec + c] = tag.charCodeAt(c);
    }
    outView.setUint32(rec + 8, cursor, false);
    outView.setUint32(rec + 12, buf.byteLength, false);
    out.set(buf, cursor);
    cursor += (buf.byteLength + 3) & ~3;
  });

  return out;
}

describe("Text overflow modes, center anchoring, and font fallback (Principle V)", () => {
  const longText =
    "Dr. Maximilian Alexander Bartholomew Wellington-Smythe III";

  it("supports exactly the 5 constitutional overflow modes", () => {
    assert.deepEqual(SUPPORTED_OVERFLOW_MODES, [
      "shrink_to_fit",
      "wrap",
      "wrap_then_shrink",
      "truncate",
      "overflow",
    ]);
  });

  it("applies shrink_to_fit on a single line toward minFontSizePx", () => {
    const result = measureAndLayoutText(longText, 240, 80, {
      fontSizePx: 48,
      overflow_behavior: { mode: "shrink_to_fit", min_font_size_px: 10 },
    });
    assert.equal(result.lines.length, 1);
    assert.ok(result.finalFontSize < 48);
    assert.ok(result.finalFontSize >= 10);
  });

  it("applies wrap at fixed size up to maxLines", () => {
    const result = layoutTextWithOverflow(longText, 220, 200, {
      fontSizePx: 28,
      maxLines: 2,
      overflowMode: "wrap",
    });
    assert.equal(result.finalFontSize, 28);
    assert.equal(result.lines.length, 2);
    assert.equal(result.didOverflow, true);
  });

  it("applies wrap_then_shrink within maxLines and height", () => {
    const result = layoutTextWithOverflow(longText, 220, 90, {
      fontSizePx: 36,
      minFontSizePx: 10,
      maxLines: 2,
      overflowMode: "wrap_then_shrink",
    });
    assert.ok(result.lines.length <= 2);
    assert.ok(result.finalFontSize < 36);
    assert.ok(result.finalFontSize >= 10);
  });

  it("applies truncate with ellipsis and overflow past box", () => {
    const truncated = layoutTextWithOverflow(longText, 200, 40, {
      fontSizePx: 28,
      overflowMode: "truncate",
    });
    assert.equal(truncated.didOverflow, true);
    assert.ok(truncated.lines[truncated.lines.length - 1].endsWith("…"));

    const overflowed = layoutTextWithOverflow(longText, 160, 40, {
      fontSizePx: 32,
      overflowMode: "overflow",
    });
    assert.equal(overflowed.finalFontSize, 32);
    assert.deepEqual(overflowed.lines, [longText]);
    assert.equal(overflowed.didOverflow, true);
  });

  it("anchors center/middle text from the exact bounding-box center", () => {
    const anchor = computeBoundingBoxAnchor(600, 120, "center", "middle");
    assert.equal(anchor.isCenterMiddleAnchored, true);
    assert.equal(anchor.anchorX, 300);
    assert.equal(anchor.anchorY, 60);

    const twoLine = layoutTextWithOverflow("Line One\nLine Two", 600, 120, {
      fontSizePx: 30,
      textAlign: "center",
      verticalAlign: "middle",
      overflowMode: "overflow",
    });
    assert.equal(twoLine.measuredLines.length, 2);
    assert.equal(
      (twoLine.measuredLines[0].y + twoLine.measuredLines[1].y) / 2,
      60,
    );
  });

  it("validates custom font bytes and falls back per element on missing glyphs or corrupt fonts", async () => {
    clearFontLoaderCache();
    const ttf = buildSyntheticAsciiTtf();

    const valid = validateFontBuffer(ttf, "ttf");
    assert.equal(valid.valid, true);
    assert.ok(valid.metrics);
    assert.deepEqual(findMissingGlyphs(valid.metrics, "Hello 日本語"), [
      "日",
      "本",
      "語",
    ]);

    const invalid = validateFontBuffer(new Uint8Array([1, 2, 3, 4]), "ttf");
    assert.equal(invalid.valid, false);

    const loader = async (family: string) => {
      if (family === "BrandSans") {
        return {
          family: "BrandSans",
          bytes: ttf,
          format: "ttf" as const,
          cacheKey: "fonts/u1/brand.ttf",
        };
      }
      if (family === "CorruptFont") {
        return {
          family: "CorruptFont",
          bytes: new Uint8Array(16),
          format: "ttf" as const,
        };
      }
      return null;
    };

    const ascii = await measureTextWithFontFallback(
      "0123456789",
      500,
      100,
      { fontFamily: "BrandSans", fontSizePx: 50, overflowMode: "overflow" },
      { loadCustomFontBytes: loader },
    );
    assert.equal(ascii.font.usedFallback, false);
    assert.equal(ascii.layout.measuredLines[0].width, 300);

    const missingGlyph = await measureTextWithFontFallback(
      "Award 日本語",
      500,
      100,
      { fontFamily: "BrandSans", fontSizePx: 40, overflowMode: "wrap_then_shrink" },
      { loadCustomFontBytes: loader },
    );
    assert.equal(missingGlyph.font.usedFallback, true);
    assert.equal(missingGlyph.font.fallbackReason, "missing_glyphs");
    assert.ok(missingGlyph.layout.lines.join(" ").includes("日本語"));

    const corrupt = await resolveFontWithFallback({
      requestedFamily: "CorruptFont",
      text: "Honoree",
      fallbackChain: ["Playfair Display"],
      loadCustomFontBytes: loader,
    });
    assert.equal(corrupt.usedFallback, true);
    assert.equal(corrupt.fallbackReason, "corrupt_font");
    assert.equal(corrupt.resolvedFamily, "Playfair Display");
  });
});
