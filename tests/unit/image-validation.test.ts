import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { computeDropLayerGeometry } from "@/lib/editor/layers";
import {
  detectImageSignature,
  precheckImageFile,
  validateImageUpload,
} from "@/lib/images/validate";

const sharpDecoder = async (bytes: Uint8Array) => {
  const meta = await sharp(Buffer.from(bytes)).metadata();
  return {
    width: meta.width,
    height: meta.height,
    format: meta.format,
  };
};

describe("Image upload validation & drop geometry (002 Phase 5, T019/T021)", () => {
  it("accepts valid PNG, JPEG, and WebP buffers with matching MIME and extension", async () => {
    const base = sharp({
      create: {
        width: 320,
        height: 180,
        channels: 4,
        background: { r: 82, g: 148, b: 255, alpha: 1 },
      },
    });

    const pngBuf = await base.clone().png().toBuffer();
    const jpegBuf = await base.clone().jpeg().toBuffer();
    const webpBuf = await base.clone().webp().toBuffer();

    const pngRes = await validateImageUpload({
      bytes: new Uint8Array(pngBuf),
      declaredMime: "image/png",
      fileName: "seal.png",
      decodeImage: sharpDecoder,
    });
    assert.equal(pngRes.ok, true);
    if (pngRes.ok) {
      assert.equal(pngRes.format, "png");
      assert.equal(pngRes.width, 320);
      assert.equal(pngRes.height, 180);
    }

    const jpegRes = await validateImageUpload({
      bytes: new Uint8Array(jpegBuf),
      declaredMime: "image/jpeg",
      fileName: "photo.jpg",
      decodeImage: sharpDecoder,
    });
    assert.equal(jpegRes.ok, true);
    if (jpegRes.ok) {
      assert.equal(jpegRes.format, "jpeg");
      assert.equal(jpegRes.extension, ".jpg");
    }

    const webpRes = await validateImageUpload({
      bytes: new Uint8Array(webpBuf),
      declaredMime: "image/webp",
      fileName: "badge.webp",
      decodeImage: sharpDecoder,
    });
    assert.equal(webpRes.ok, true);
    if (webpRes.ok) {
      assert.equal(webpRes.format, "webp");
      assert.equal(webpRes.mimeType, "image/webp");
    }
  });

  it("rejects MIME/extension mismatch against actual byte signature", async () => {
    const pngBuf = await sharp({
      create: {
        width: 100,
        height: 100,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const badExt = await validateImageUpload({
      bytes: new Uint8Array(pngBuf),
      declaredMime: "image/png",
      fileName: "spoof.jpg",
      decodeImage: sharpDecoder,
    });
    assert.equal(badExt.ok, false);
    if (!badExt.ok) {
      assert.equal(badExt.status, 400);
    }

    const badMime = await validateImageUpload({
      bytes: new Uint8Array(pngBuf),
      declaredMime: "image/webp",
      fileName: "real.png",
      decodeImage: sharpDecoder,
    });
    assert.equal(badMime.ok, false);
    if (!badMime.ok) {
      assert.equal(badMime.status, 400);
    }
  });

  it("rejects empty, oversized, corrupt, and unsupported files", async () => {
    const emptyRes = await validateImageUpload({
      bytes: new Uint8Array(0),
      declaredMime: "image/png",
      fileName: "empty.png",
      decodeImage: sharpDecoder,
    });
    assert.equal(emptyRes.ok, false);
    if (!emptyRes.ok) assert.equal(emptyRes.status, 400);

    const pngBuf = await sharp({
      create: {
        width: 40,
        height: 40,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const oversized = await validateImageUpload({
      bytes: new Uint8Array(pngBuf),
      declaredMime: "image/png",
      fileName: "huge.png",
      maxBytes: 16,
      decodeImage: sharpDecoder,
    });
    assert.equal(oversized.ok, false);
    if (!oversized.ok) assert.equal(oversized.status, 413);

    // Corrupt bytes starting with PNG magic header
    const corruptPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xde, 0xad, 0xbe, 0xef,
    ]);
    assert.equal(detectImageSignature(corruptPng), "png");
    const corruptRes = await validateImageUpload({
      bytes: corruptPng,
      declaredMime: "image/png",
      fileName: "corrupt.png",
      decodeImage: sharpDecoder,
    });
    assert.equal(corruptRes.ok, false);
    if (!corruptRes.ok) assert.equal(corruptRes.status, 400);

    // Client pre-checks reject SVG/PDF/empty/oversized immediately
    assert.equal(
      precheckImageFile({ name: "doc.pdf", type: "application/pdf", size: 500 })
        .ok,
      false,
    );
    assert.equal(
      precheckImageFile({ name: "empty.png", type: "image/png", size: 0 }).ok,
      false,
    );
    assert.equal(
      precheckImageFile(
        { name: "big.png", type: "image/png", size: 20 * 1024 * 1024 },
        15 * 1024 * 1024,
      ).ok,
      false,
    );
  });

  it("places dropped images at scaled intrinsic coordinates with aspect fit and canvas clamping", () => {
    const geom = computeDropLayerGeometry({
      canvasWidth: 1600,
      canvasHeight: 1000,
      scale: 0.5,
      rect: { left: 200, top: 100 },
      clientX: 200 + 780, // intrinsic X = 1560 (near right edge)
      clientY: 100 + 490, // intrinsic Y = 980 (near bottom edge)
      naturalWidth: 1000,
      naturalHeight: 1000,
    });

    // Max box = 45% of 1600x1000 => 720x450; square image fits to 450x450
    assert.equal(geom.width, 450);
    assert.equal(geom.height, 450);
    // Clamped inside [0, 1600 - 450] x [0, 1000 - 450]
    assert.equal(geom.posX, 1600 - 450);
    assert.equal(geom.posY, 1000 - 450);
  });
});
