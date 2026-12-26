import type { DesignElementStyles, DesignElementType } from "@/db/schema";

/**
 * Pure layer workspace helpers per `specs/002-editor-revamp/data-model.md`
 * and `specs/002-editor-revamp/contracts/layer-workspace-ui.md` (T012).
 *
 * Covers:
 * - Render sorting (ascending `zIndex`, creation/id tie-break) & panel sorting (topmost first)
 * - Contiguous z-index normalization & up/down reordering
 * - Derived human-readable layer identifiers
 * - Unique trimmed placeholder-key derivation in displayed order
 * - Default text & uploaded image layer factories
 * - Drop-point intrinsic geometry with 45% canvas aspect-fit and clamping
 * - Storage-key -> `/api/storage/<encoded>` image source resolution
 */

export interface LayerElement {
  id: string;
  type: DesignElementType;
  fieldKey: string | null;
  content: string | null;
  posX: number;
  posY: number;
  width: number;
  height: number;
  rotation: number;
  zIndex: number;
  isLocked: boolean;
  isVisible: boolean;
  styles: DesignElementStyles;
  createdAt?: string;
}

export interface CanvasDimensions {
  width: number;
  height: number;
}

export interface UploadedImageLayerMeta {
  fileUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  originalName?: string;
}

export interface DropGeometryInput {
  canvasWidth: number;
  canvasHeight: number;
  scale: number;
  rect: { left: number; top: number };
  clientX: number;
  clientY: number;
  naturalWidth: number;
  naturalHeight: number;
}

export interface LayerGeometry {
  posX: number;
  posY: number;
  width: number;
  height: number;
}

export const DEFAULT_TEXT_LAYER_STYLES: DesignElementStyles = {
  fontFamily: "sans-serif",
  fontSizePx: 48,
  minFontSizePx: 12,
  fontWeight: 600,
  fontStyle: "normal",
  color: "#111827",
  lineHeight: 1.2,
  textAlign: "center",
  verticalAlign: "middle",
  overflowMode: "wrap_then_shrink",
  opacity: 1,
};

export const DEFAULT_IMAGE_LAYER_STYLES: DesignElementStyles = {
  objectFit: "contain",
  opacity: 1,
};

const MAX_STATIC_LABEL_CHARS = 24;
const DEFAULT_IMAGE_MAX_CANVAS_RATIO = 0.45;

export function layerKindLabel(type: DesignElementType): string {
  switch (type) {
    case "placeholder":
      return "Dynamic Text";
    case "static_text":
      return "Static Text";
    case "image":
      return "Image";
  }
}

function compareLayersAscending(a: LayerElement, b: LayerElement): number {
  if (a.zIndex !== b.zIndex) {
    return a.zIndex - b.zIndex;
  }
  const aCreated = a.createdAt ?? "";
  const bCreated = b.createdAt ?? "";
  if (aCreated !== bCreated) {
    return aCreated.localeCompare(bCreated);
  }
  return a.id.localeCompare(b.id);
}

/**
 * Returns layers sorted bottom-to-top (ascending `zIndex`, tie-break `createdAt` then `id`).
 */
export function sortLayersForRender<T extends LayerElement>(layers: readonly T[]): T[] {
  return [...layers].sort(compareLayersAscending);
}

/**
 * Returns layers sorted top-to-bottom (descending stacking order) for the Layers panel.
 */
export function sortLayersForPanel<T extends LayerElement>(layers: readonly T[]): T[] {
  return sortLayersForRender(layers).reverse();
}

/**
 * Produces a new array whose `zIndex` values are contiguous `0..n-1` in render order.
 */
export function normalizeZIndexes<T extends LayerElement>(layers: readonly T[]): T[] {
  return sortLayersForRender(layers).map((layer, index) => ({
    ...layer,
    zIndex: index,
  }));
}

/**
 * Moves a layer one step up (higher visual stacking order) or down (lower stacking order),
 * rewriting contiguous `zIndex` values `0..n-1` without mutating the input array.
 */
export function moveLayer<T extends LayerElement>(
  layers: readonly T[],
  layerId: string,
  direction: "up" | "down",
): T[] {
  const ordered = sortLayersForRender(layers);
  const currentIndex = ordered.findIndex((layer) => layer.id === layerId);
  if (currentIndex === -1) {
    return normalizeZIndexes(ordered);
  }

  const targetIndex =
    direction === "up" ? currentIndex + 1 : currentIndex - 1;
  if (targetIndex < 0 || targetIndex >= ordered.length) {
    return ordered.map((layer, index) => ({ ...layer, zIndex: index }));
  }

  const reordered = [...ordered];
  const [moved] = reordered.splice(currentIndex, 1);
  reordered.splice(targetIndex, 0, moved);

  return reordered.map((layer, index) => ({
    ...layer,
    zIndex: index,
  }));
}

/**
 * Derives the readable Layers-panel identifier per `data-model.md`:
 * - Dynamic Text: `Dynamic · {fieldKey}` or `Dynamic · unassigned`
 * - Static Text: `Static · "{first 24 chars}"` or `Static text`
 * - Image: `Image · {assetFileName}` or `Image layer`
 */
export function deriveLayerLabel(layer: LayerElement): string {
  if (layer.type === "placeholder") {
    const key = layer.fieldKey?.trim();
    return key ? `Dynamic · ${key}` : "Dynamic · unassigned";
  }

  if (layer.type === "static_text") {
    const raw = layer.content?.replace(/\s+/g, " ").trim() ?? "";
    if (!raw) return "Static text";
    const clipped =
      raw.length > MAX_STATIC_LABEL_CHARS
        ? `${raw.slice(0, MAX_STATIC_LABEL_CHARS)}…`
        : raw;
    return `Static · "${clipped}"`;
  }

  const fileName = layer.styles?.assetFileName?.trim();
  return fileName ? `Image · ${fileName}` : "Image layer";
}

/**
 * Derives unique non-empty trimmed placeholder field keys in visual ascending `zIndex` order
 * (first occurrence wins) per `data-model.md` (`Placeholder Field.ordering` & `.uniqueness`).
 */
export function derivePlaceholderKeys(layers: readonly LayerElement[]): string[] {
  const ordered = sortLayersForRender(layers);
  const seen = new Set<string>();
  const keys: string[] = [];

  for (const layer of ordered) {
    if (layer.type !== "placeholder") continue;
    const trimmed = layer.fieldKey?.trim() ?? "";
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    keys.push(trimmed);
  }

  return keys;
}

/**
 * Generates a unique default field key (`recipient_name`, `recipient_name_2`, ...).
 */
export function nextDefaultFieldKey(
  existingLayers: readonly LayerElement[],
  baseKey = "recipient_name",
): string {
  const existingKeys = new Set(derivePlaceholderKeys(existingLayers));
  if (!existingKeys.has(baseKey)) {
    return baseKey;
  }

  let suffix = 2;
  while (existingKeys.has(`${baseKey}_${suffix}`)) {
    suffix += 1;
  }
  return `${baseKey}_${suffix}`;
}

function computeAspectFitSize(
  naturalWidth: number,
  naturalHeight: number,
  canvasWidth: number,
  canvasHeight: number,
): { width: number; height: number } {
  const safeCanvasW = Math.max(1, canvasWidth);
  const safeCanvasH = Math.max(1, canvasHeight);
  const maxW = Math.max(1, safeCanvasW * DEFAULT_IMAGE_MAX_CANVAS_RATIO);
  const maxH = Math.max(1, safeCanvasH * DEFAULT_IMAGE_MAX_CANVAS_RATIO);

  const safeNatW = Math.max(1, naturalWidth);
  const safeNatH = Math.max(1, naturalHeight);

  const fitScale = Math.min(maxW / safeNatW, maxH / safeNatH, 1);
  // If the image is smaller than the box, keep its natural size (still bounded by canvas)
  const effectiveScale =
    safeNatW <= maxW && safeNatH <= maxH
      ? Math.min(safeCanvasW / safeNatW, safeCanvasH / safeNatH, 1)
      : fitScale;

  return {
    width: Math.max(1, Math.min(safeCanvasW, Math.round(safeNatW * effectiveScale))),
    height: Math.max(1, Math.min(safeCanvasH, Math.round(safeNatH * effectiveScale))),
  };
}

/**
 * Computes initial intrinsic canvas placement for an image dropped at `(clientX, clientY)`.
 * Preserves aspect ratio within 45% of canvas dimensions, centers on the drop point,
 * and clamps inside `[0, canvasWidth - width]` × `[0, canvasHeight - height]`.
 */
export function computeDropLayerGeometry(input: DropGeometryInput): LayerGeometry {
  const safeScale = input.scale > 0 ? input.scale : 1;
  const intrinsicCenterX = (input.clientX - input.rect.left) / safeScale;
  const intrinsicCenterY = (input.clientY - input.rect.top) / safeScale;

  const { width, height } = computeAspectFitSize(
    input.naturalWidth,
    input.naturalHeight,
    input.canvasWidth,
    input.canvasHeight,
  );

  const rawX = intrinsicCenterX - width / 2;
  const rawY = intrinsicCenterY - height / 2;

  const maxX = Math.max(0, input.canvasWidth - width);
  const maxY = Math.max(0, input.canvasHeight - height);

  return {
    posX: Math.round(Math.min(maxX, Math.max(0, rawX))),
    posY: Math.round(Math.min(maxY, Math.max(0, rawY))),
    width,
    height,
  };
}

/**
 * Creates a new Dynamic Text (`placeholder`) or Static Text (`static_text`) layer
 * centered on the canvas at the top stacking position.
 */
export function createDefaultTextLayer(
  type: "placeholder" | "static_text",
  existingLayers: readonly LayerElement[],
  canvas: CanvasDimensions,
): LayerElement {
  const defaultWidth = Math.max(1, Math.round(canvas.width * 0.45));
  const defaultHeight = Math.max(1, Math.round(canvas.height * 0.12));
  const nextZ = existingLayers.length;

  return {
    id: crypto.randomUUID(),
    type,
    fieldKey:
      type === "placeholder" ? nextDefaultFieldKey(existingLayers) : null,
    content: type === "static_text" ? "Certificate of Achievement" : null,
    posX: Math.round((canvas.width - defaultWidth) / 2),
    posY: Math.round((canvas.height - defaultHeight) / 2),
    width: defaultWidth,
    height: defaultHeight,
    rotation: 0,
    zIndex: nextZ,
    isLocked: false,
    isVisible: true,
    styles: { ...DEFAULT_TEXT_LAYER_STYLES },
    createdAt: new Date().toISOString(),
  };
}

/**
 * Creates a new Image layer from an uploaded asset at the canvas centre (or explicit drop geometry).
 */
export function createUploadedImageLayer(
  asset: UploadedImageLayerMeta,
  existingLayers: readonly LayerElement[],
  canvas: CanvasDimensions,
  geometryOverride?: LayerGeometry,
): LayerElement {
  const geometry =
    geometryOverride ??
    (() => {
      const { width, height } = computeAspectFitSize(
        asset.naturalWidth,
        asset.naturalHeight,
        canvas.width,
        canvas.height,
      );
      return {
        posX: Math.max(0, Math.round((canvas.width - width) / 2)),
        posY: Math.max(0, Math.round((canvas.height - height) / 2)),
        width,
        height,
      };
    })();

  return {
    id: crypto.randomUUID(),
    type: "image",
    fieldKey: null,
    content: asset.fileUrl,
    posX: geometry.posX,
    posY: geometry.posY,
    width: geometry.width,
    height: geometry.height,
    rotation: 0,
    zIndex: existingLayers.length,
    isLocked: false,
    isVisible: true,
    styles: {
      ...DEFAULT_IMAGE_LAYER_STYLES,
      ...(asset.originalName ? { assetFileName: asset.originalName } : {}),
    },
    createdAt: new Date().toISOString(),
  };
}

/**
 * Resolves a layer's `content` value to a displayable `<img src>` URL:
 * - Owned local storage keys (`assets/<userId>/<uuid>.<ext>`) -> `/api/storage/<encoded>`
 * - Already-resolved `/api/storage/...`, `data:`, or legacy `http(s)://` URLs -> returned as-is
 */
export function resolveImageSrc(content: string | null | undefined): string | null {
  const trimmed = content?.trim();
  if (!trimmed) return null;

  if (
    trimmed.startsWith("/api/storage/") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }

  const encodedKey = trimmed
    .replaceAll("\\", "/")
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");

  return encodedKey ? `/api/storage/${encodedKey}` : null;
}

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export interface ResizeGeometryInput {
  origin: LayerGeometry;
  handle: ResizeHandle;
  /** Pointer X movement already converted to intrinsic canvas pixels (`dx / scale`). */
  deltaX: number;
  /** Pointer Y movement already converted to intrinsic canvas pixels (`dy / scale`). */
  deltaY: number;
  /** Layer rotation in degrees (default `0`). */
  rotationDeg?: number;
  /** Lock aspect ratio when resizing from a corner handle. */
  preserveAspectRatio?: boolean;
  /** Minimum allowed intrinsic width/height in pixels (default `20`). */
  minSize?: number;
}

const DEFAULT_MIN_LAYER_SIZE_PX = 20;

export function isCornerResizeHandle(handle: ResizeHandle): boolean {
  return (
    handle === "nw" ||
    handle === "ne" ||
    handle === "sw" ||
    handle === "se"
  );
}

/**
 * Computes the next intrinsic `{ posX, posY, width, height }` for a layer being
 * resized via one of the 8 canvas handles, keeping the opposite edge/corner
 * anchored even when the layer is rotated or aspect-ratio locked.
 */
export function computeResizedLayerGeometry(
  input: ResizeGeometryInput,
): LayerGeometry {
  const { origin, handle, deltaX, deltaY } = input;
  const minSize = Math.max(1, input.minSize ?? DEFAULT_MIN_LAYER_SIZE_PX);
  const rotationDeg = input.rotationDeg ?? 0;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // Project canvas-space pointer delta onto the layer's local X/Y axes.
  const localDx = deltaX * cos + deltaY * sin;
  const localDy = -deltaX * sin + deltaY * cos;

  const hasW = handle.includes("w");
  const hasE = handle.includes("e");
  const hasN = handle.includes("n");
  const hasS = handle.includes("s");

  const startWidth = Math.max(minSize, origin.width);
  const startHeight = Math.max(minSize, origin.height);

  let nextWidth = startWidth;
  let nextHeight = startHeight;

  if (hasE) {
    nextWidth = Math.max(minSize, startWidth + localDx);
  } else if (hasW) {
    nextWidth = Math.max(minSize, startWidth - localDx);
  }

  if (hasS) {
    nextHeight = Math.max(minSize, startHeight + localDy);
  } else if (hasN) {
    nextHeight = Math.max(minSize, startHeight - localDy);
  }

  if (input.preserveAspectRatio && isCornerResizeHandle(handle)) {
    const aspect = startWidth / startHeight;
    const scaleX = nextWidth / startWidth;
    const scaleY = nextHeight / startHeight;

    if (Math.abs(scaleX - 1) >= Math.abs(scaleY - 1)) {
      nextHeight = nextWidth / aspect;
    } else {
      nextWidth = nextHeight * aspect;
    }

    if (nextWidth < minSize) {
      nextWidth = minSize;
      nextHeight = nextWidth / aspect;
    }
    if (nextHeight < minSize) {
      nextHeight = minSize;
      nextWidth = nextHeight * aspect;
    }
  }

  const width = Math.max(minSize, Math.round(nextWidth));
  const height = Math.max(minSize, Math.round(nextHeight));

  const dw = width - startWidth;
  const dh = height - startHeight;

  // Local-space displacement of the layer's center that keeps the opposite edge pinned.
  const localCenterShiftX = hasE ? dw / 2 : hasW ? -dw / 2 : 0;
  const localCenterShiftY = hasS ? dh / 2 : hasN ? -dh / 2 : 0;

  // Rotate center displacement back to canvas space.
  const canvasCenterShiftX =
    localCenterShiftX * cos - localCenterShiftY * sin;
  const canvasCenterShiftY =
    localCenterShiftX * sin + localCenterShiftY * cos;

  const originCenterX = origin.posX + startWidth / 2;
  const originCenterY = origin.posY + startHeight / 2;
  const nextCenterX = originCenterX + canvasCenterShiftX;
  const nextCenterY = originCenterY + canvasCenterShiftY;

  return {
    posX: Math.round(nextCenterX - width / 2),
    posY: Math.round(nextCenterY - height / 2),
    width,
    height,
  };
}
