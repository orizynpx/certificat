import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeDropLayerGeometry,
  computeResizedLayerGeometry,
  createDefaultTextLayer,
  createUploadedImageLayer,
  deriveLayerLabel,
  derivePlaceholderKeys,
  moveLayer,
  nextDefaultFieldKey,
  normalizeZIndexes,
  resolveImageSrc,
  sortLayersForPanel,
  sortLayersForRender,
  type LayerElement,
} from "@/lib/editor/layers";

function makeLayer(overrides: Partial<LayerElement> & { id: string }): LayerElement {
  return {
    type: "placeholder",
    fieldKey: "recipient_name",
    content: null,
    posX: 100,
    posY: 100,
    width: 300,
    height: 80,
    rotation: 0,
    zIndex: 0,
    isLocked: false,
    isVisible: true,
    styles: {},
    ...overrides,
  };
}

describe("Unified layer workspace helpers (002 Phase 4, T011/T012)", () => {
  it("sorts layers ascending for render and descending (topmost first) for Layers panel", () => {
    const layers = [
      makeLayer({ id: "b", zIndex: 2, createdAt: "2026-12-25T00:00:02.000Z" }),
      makeLayer({ id: "a", zIndex: 0, createdAt: "2026-12-25T00:00:01.000Z" }),
      makeLayer({ id: "c", zIndex: 2, createdAt: "2026-12-25T00:00:01.000Z" }),
    ];

    const renderOrder = sortLayersForRender(layers);
    assert.deepEqual(
      renderOrder.map((l) => l.id),
      ["a", "c", "b"],
    );

    const panelOrder = sortLayersForPanel(layers);
    assert.deepEqual(
      panelOrder.map((l) => l.id),
      ["b", "c", "a"],
    );
  });

  it("normalizes contiguous z-indexes and moves layers up/down without mutating inputs", () => {
    const initial = [
      makeLayer({ id: "bottom", zIndex: 10 }),
      makeLayer({ id: "middle", zIndex: 25 }),
      makeLayer({ id: "top", zIndex: 99 }),
    ];

    const normalized = normalizeZIndexes(initial);
    assert.deepEqual(
      normalized.map((l) => [l.id, l.zIndex]),
      [
        ["bottom", 0],
        ["middle", 1],
        ["top", 2],
      ],
    );
    // Input untouched
    assert.equal(initial[0].zIndex, 10);

    // Move middle up (higher visual zIndex -> swaps with top)
    const movedUp = moveLayer(normalized, "middle", "up");
    assert.deepEqual(
      sortLayersForRender(movedUp).map((l) => [l.id, l.zIndex]),
      [
        ["bottom", 0],
        ["top", 1],
        ["middle", 2],
      ],
    );

    // Move top layer further up is a no-op
    const topNoOp = moveLayer(movedUp, "middle", "up");
    assert.deepEqual(
      sortLayersForRender(topNoOp).map((l) => l.id),
      ["bottom", "top", "middle"],
    );

    // Move top down -> swaps with previous
    const movedDown = moveLayer(movedUp, "middle", "down");
    assert.deepEqual(
      sortLayersForRender(movedDown).map((l) => [l.id, l.zIndex]),
      [
        ["bottom", 0],
        ["middle", 1],
        ["top", 2],
      ],
    );
  });

  it("derives readable layer identifiers per data-model.md", () => {
    assert.equal(
      deriveLayerLabel(
        makeLayer({ id: "1", type: "placeholder", fieldKey: "recipient_name" }),
      ),
      "Dynamic · recipient_name",
    );
    assert.equal(
      deriveLayerLabel(
        makeLayer({ id: "2", type: "placeholder", fieldKey: "   " }),
      ),
      "Dynamic · unassigned",
    );
    assert.equal(
      deriveLayerLabel(
        makeLayer({
          id: "3",
          type: "static_text",
          fieldKey: null,
          content: "Certificate of Extraordinary Achievement",
        }),
      ),
      'Static · "Certificate of Extraordi…"',
    );
    assert.equal(
      deriveLayerLabel(
        makeLayer({
          id: "4",
          type: "static_text",
          fieldKey: null,
          content: "   ",
        }),
      ),
      "Static text",
    );
    assert.equal(
      deriveLayerLabel(
        makeLayer({
          id: "5",
          type: "image",
          fieldKey: null,
          content: "assets/u1/seal.png",
          styles: { assetFileName: "seal.png" },
        }),
      ),
      "Image · seal.png",
    );
    assert.equal(
      deriveLayerLabel(
        makeLayer({
          id: "6",
          type: "image",
          fieldKey: null,
          content: "assets/u1/seal.png",
          styles: {},
        }),
      ),
      "Image layer",
    );
  });

  it("derives unique trimmed placeholder keys in visual ascending z-index order", () => {
    const layers = [
      makeLayer({ id: "1", type: "placeholder", fieldKey: " program ", zIndex: 2 }),
      makeLayer({ id: "2", type: "static_text", fieldKey: null, content: "Hi", zIndex: 0 }),
      makeLayer({ id: "3", type: "placeholder", fieldKey: "recipient_name", zIndex: 1 }),
      makeLayer({ id: "4", type: "placeholder", fieldKey: "recipient_name", zIndex: 3 }),
      makeLayer({ id: "5", type: "placeholder", fieldKey: "   ", zIndex: 4 }),
      makeLayer({ id: "6", type: "placeholder", fieldKey: "date", zIndex: 5 }),
    ];

    assert.deepEqual(derivePlaceholderKeys(layers), [
      "recipient_name",
      "program",
      "date",
    ]);
  });

  it("generates unique default field keys and default text/image layer factories", () => {
    const existing = [
      makeLayer({ id: "1", type: "placeholder", fieldKey: "recipient_name", zIndex: 0 }),
      makeLayer({ id: "2", type: "placeholder", fieldKey: "recipient_name_2", zIndex: 1 }),
    ];
    assert.equal(nextDefaultFieldKey(existing), "recipient_name_3");
    assert.equal(nextDefaultFieldKey([]), "recipient_name");

    const dynamicLayer = createDefaultTextLayer("placeholder", existing, {
      width: 1200,
      height: 800,
    });
    assert.equal(dynamicLayer.type, "placeholder");
    assert.equal(dynamicLayer.fieldKey, "recipient_name_3");
    assert.equal(dynamicLayer.content, null);
    assert.equal(dynamicLayer.zIndex, 2);
    assert.equal(dynamicLayer.isLocked, false);
    assert.equal(dynamicLayer.isVisible, true);

    const staticLayer = createDefaultTextLayer("static_text", existing, {
      width: 1200,
      height: 800,
    });
    assert.equal(staticLayer.type, "static_text");
    assert.equal(staticLayer.fieldKey, null);
    assert.ok(staticLayer.content && staticLayer.content.length > 0);
    assert.equal(staticLayer.zIndex, 2);

    const imgLayer = createUploadedImageLayer(
      {
        fileUrl: "assets/u1/uuid.png",
        naturalWidth: 1000,
        naturalHeight: 500,
        originalName: "seal.png",
      },
      existing,
      { width: 1200, height: 800 },
    );
    assert.equal(imgLayer.type, "image");
    assert.equal(imgLayer.content, "assets/u1/uuid.png");
    assert.equal(imgLayer.styles.assetFileName, "seal.png");
    assert.equal(imgLayer.styles.objectFit, "contain");
    assert.equal(imgLayer.zIndex, 2);
    // Aspect ratio preserved (2:1) and <= 45% of canvas (540x360)
    assert.equal(imgLayer.width, 540);
    assert.equal(imgLayer.height, 270);
  });

  it("resolves owned storage keys to /api/storage URLs and leaves http(s)/data URLs readable", () => {
    assert.equal(
      resolveImageSrc("assets/user 1/seal file.png"),
      "/api/storage/assets/user%201/seal%20file.png",
    );
    assert.equal(
      resolveImageSrc("/api/storage/assets/u1/seal.png"),
      "/api/storage/assets/u1/seal.png",
    );
    assert.equal(
      resolveImageSrc("https://example.com/legacy.png"),
      "https://example.com/legacy.png",
    );
    assert.equal(resolveImageSrc("data:image/png;base64,AAA"), "data:image/png;base64,AAA");
    assert.equal(resolveImageSrc(null), null);
    assert.equal(resolveImageSrc("   "), null);
  });

  it("computes drop geometry in intrinsic canvas pixels with aspect fit and clamping", () => {
    const geom = computeDropLayerGeometry({
      canvasWidth: 1000,
      canvasHeight: 500,
      scale: 0.5,
      rect: { left: 100, top: 50 },
      clientX: 100 + 250, // intrinsic X = 500
      clientY: 50 + 125, // intrinsic Y = 250
      naturalWidth: 800,
      naturalHeight: 400,
    });

    // 45% of 1000x500 is 450x225; 800x400 fits exactly to 450x225
    assert.equal(geom.width, 450);
    assert.equal(geom.height, 225);
    assert.equal(geom.posX, Math.round(500 - 450 / 2));
    assert.equal(geom.posY, Math.round(250 - 225 / 2));

    // Edge drop near top-left clamps inside canvas
    const clamped = computeDropLayerGeometry({
      canvasWidth: 1000,
      canvasHeight: 500,
      scale: 0.5,
      rect: { left: 100, top: 50 },
      clientX: 105,
      clientY: 55,
      naturalWidth: 800,
      naturalHeight: 400,
    });
    assert.equal(clamped.posX, 0);
    assert.equal(clamped.posY, 0);
  });

  it("resizes layers from corner and edge handles with aspect-ratio lock and opposite-corner anchoring", () => {
    const origin = { posX: 100, posY: 80, width: 200, height: 100 };

    // Bottom-right corner with aspect ratio preserved (default for Image layers)
    const seAspect = computeResizedLayerGeometry({
      origin,
      handle: "se",
      deltaX: 100,
      deltaY: 10,
      preserveAspectRatio: true,
    });
    assert.deepEqual(seAspect, {
      posX: 100,
      posY: 80,
      width: 300,
      height: 150,
    });

    // Top-left corner pins bottom-right corner at (300, 180)
    const nwPinned = computeResizedLayerGeometry({
      origin,
      handle: "nw",
      deltaX: 50,
      deltaY: 25,
      preserveAspectRatio: true,
    });
    assert.equal(nwPinned.posX + nwPinned.width, 300);
    assert.equal(nwPinned.posY + nwPinned.height, 180);
    assert.equal(nwPinned.width, 150);
    assert.equal(nwPinned.height, 75);

    // Right edge adjusts width independently and clamps to minSize
    const edgeE = computeResizedLayerGeometry({
      origin,
      handle: "e",
      deltaX: -500,
      deltaY: 99,
      minSize: 20,
    });
    assert.deepEqual(edgeE, {
      posX: 100,
      posY: 80,
      width: 20,
      height: 100,
    });

    // Top edge adjusts height and shifts posY while pinning bottom edge
    const edgeN = computeResizedLayerGeometry({
      origin,
      handle: "n",
      deltaX: 0,
      deltaY: -40,
    });
    assert.deepEqual(edgeN, {
      posX: 100,
      posY: 40,
      width: 200,
      height: 140,
    });
  });
});
