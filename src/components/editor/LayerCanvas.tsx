"use client";

import { UploadCloudIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { resolvePreviewFontFamily } from "@/lib/editor/fonts";
import {
  computeResizedLayerGeometry,
  isCornerResizeHandle,
  resolveImageSrc,
  sortLayersForRender,
  type LayerElement,
  type LayerGeometry,
  type ResizeHandle,
} from "@/lib/editor/layers";
import { measureAndLayoutText } from "@/lib/rendering/text-measurement";
import { cn } from "@/lib/utils";

const RESIZE_HANDLES: ReadonlyArray<{
  handle: ResizeHandle;
  label: string;
  cursor: string;
  left: string;
  top: string;
}> = [
  { handle: "nw", label: "Resize top-left", cursor: "nwse-resize", left: "0%", top: "0%" },
  { handle: "n", label: "Resize top", cursor: "ns-resize", left: "50%", top: "0%" },
  { handle: "ne", label: "Resize top-right", cursor: "nesw-resize", left: "100%", top: "0%" },
  { handle: "e", label: "Resize right", cursor: "ew-resize", left: "100%", top: "50%" },
  { handle: "se", label: "Resize bottom-right", cursor: "nwse-resize", left: "100%", top: "100%" },
  { handle: "s", label: "Resize bottom", cursor: "ns-resize", left: "50%", top: "100%" },
  { handle: "sw", label: "Resize bottom-left", cursor: "nesw-resize", left: "0%", top: "100%" },
  { handle: "w", label: "Resize left", cursor: "ew-resize", left: "0%", top: "50%" },
];

export interface CanvasDropPayload {
  files: File[];
  clientX: number;
  clientY: number;
  rect: { left: number; top: number };
  scale: number;
}

export interface LayerCanvasProps {
  backgroundSrc: string;
  canvasWidth: number;
  canvasHeight: number;
  layers: readonly LayerElement[];
  selectedId: string | null;
  fontLoadRevision?: number;
  disabled?: boolean;
  dropDisabled?: boolean;
  uploadingImage?: boolean;
  resolvePlaceholderText: (fieldKey: string | null) => string;
  onSelect: (id: string | null) => void;
  onMoveLayerPosition: (id: string, posX: number, posY: number) => void;
  onResizeLayer?: (id: string, geometry: LayerGeometry) => void;
  onDropFiles?: (payload: CanvasDropPayload) => void;
}

function isFileDragEvent(event: React.DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes("Files");
}

/**
 * Interactive intrinsic-pixel canvas stage supporting unified layer rendering,
 * unlocked pointer dragging, selection outlines, unchanged `measureAndLayoutText`
 * rendering parity, and file drag-and-drop image placement (T016 & T026).
 */
export function LayerCanvas({
  backgroundSrc,
  canvasWidth,
  canvasHeight,
  layers,
  selectedId,
  fontLoadRevision = 0,
  disabled = false,
  dropDisabled = false,
  uploadingImage = false,
  resolvePlaceholderText,
  onSelect,
  onMoveLayerPosition,
  onResizeLayer,
  onDropFiles,
}: LayerCanvasProps) {
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const dragDepthRef = useRef(0);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 0,
  });
  const [isDragOver, setIsDragOver] = useState(false);
  const [resizingState, setResizingState] = useState<{
    id: string;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    const node = stageWrapperRef.current;
    if (!node) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry && entry.contentRect.width > 0) {
        setStageSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Prevent browser navigation when files are dropped outside the canvas inside the app (FR-018 / contract)
  useEffect(() => {
    const preventWindowFileDrop = (event: DragEvent) => {
      const types = event.dataTransfer?.types;
      if (types && Array.from(types).includes("Files")) {
        event.preventDefault();
      }
    };
    window.addEventListener("dragover", preventWindowFileDrop);
    window.addEventListener("drop", preventWindowFileDrop);
    return () => {
      window.removeEventListener("dragover", preventWindowFileDrop);
      window.removeEventListener("drop", preventWindowFileDrop);
    };
  }, []);

  // Intrinsic pixel coordinate scale factor (Principle IV):
  // fits cleanly inside both width and available viewport height so the canvas never pushes the page to scroll.
  const scale = useMemo(() => {
    const scaleByWidth = (stageSize.width - 32) / Math.max(1, canvasWidth);
    const scaleByHeight =
      stageSize.height > 64
        ? (stageSize.height - 32) / Math.max(1, canvasHeight)
        : Number.POSITIVE_INFINITY;
    return Math.min(1, Math.max(0.1, Math.min(scaleByWidth, scaleByHeight)));
  }, [stageSize.width, stageSize.height, canvasWidth, canvasHeight]);

  const visibleLayers = useMemo(
    () => sortLayersForRender(layers).filter((layer) => layer.isVisible),
    [layers],
  );

  function startDrag(
    event: React.PointerEvent<HTMLDivElement>,
    layer: LayerElement,
  ) {
    event.stopPropagation();
    onSelect(layer.id);
    if (disabled || layer.isLocked) return;

    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const originX = layer.posX;
    const originY = layer.posY;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startClientX) / scale;
      const dy = (moveEvent.clientY - startClientY) / scale;
      onMoveLayerPosition(
        layer.id,
        Math.round(originX + dx),
        Math.round(originY + dy),
      );
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }

  function startResize(
    event: React.PointerEvent<HTMLButtonElement>,
    layer: LayerElement,
    handle: ResizeHandle,
  ) {
    event.stopPropagation();
    event.preventDefault();
    onSelect(layer.id);
    if (disabled || layer.isLocked || !onResizeLayer) return;

    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const origin: LayerGeometry = {
      posX: layer.posX,
      posY: layer.posY,
      width: layer.width,
      height: layer.height,
    };
    const isCorner = isCornerResizeHandle(handle);

    setResizingState({
      id: layer.id,
      width: Math.round(layer.width),
      height: Math.round(layer.height),
    });

    const handleMove = (moveEvent: PointerEvent) => {
      const deltaX = (moveEvent.clientX - startClientX) / scale;
      const deltaY = (moveEvent.clientY - startClientY) / scale;
      // Image layers keep aspect ratio from corners by default (hold Shift to stretch freely);
      // text layers resize freely by default (hold Shift to lock aspect ratio).
      const preserveAspectRatio = isCorner
        ? layer.type === "image"
          ? !moveEvent.shiftKey
          : moveEvent.shiftKey
        : false;

      const next = computeResizedLayerGeometry({
        origin,
        handle,
        deltaX,
        deltaY,
        rotationDeg: layer.rotation,
        preserveAspectRatio,
      });

      setResizingState({
        id: layer.id,
        width: next.width,
        height: next.height,
      });
      onResizeLayer(layer.id, next);
    };

    const handleUp = () => {
      setResizingState(null);
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }

  function handleDragEnter(event: React.DragEvent<HTMLDivElement>) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (dropDisabled) return;
    dragDepthRef.current += 1;
    setIsDragOver(true);
  }

  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (dropDisabled) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);

    if (dropDisabled || !onDropFiles) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) return;

    const rectSource = canvasBoxRef.current ?? stageWrapperRef.current;
    const domRect = rectSource?.getBoundingClientRect();
    const rect = domRect
      ? { left: domRect.left, top: domRect.top }
      : { left: 0, top: 0 };

    onDropFiles({
      files,
      clientX: event.clientX,
      clientY: event.clientY,
      rect,
      scale,
    });
  }

  return (
    <div
      ref={stageWrapperRef}
      onClick={() => onSelect(null)}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        "relative flex min-h-[420px] items-center justify-center overflow-auto rounded-base border-2 border-border bg-background/70 p-4 shadow-shadow transition-colors lg:h-full lg:min-h-0 scrollbar",
        isDragOver && "bg-main/15 ring-2 ring-main ring-offset-2",
      )}
    >
      <div
        ref={canvasBoxRef}
        style={{
          width: canvasWidth * scale,
          height: canvasHeight * scale,
          position: "relative",
        }}
        className="shrink-0 border-2 border-border bg-secondary-background shadow-shadow"
      >
        <div
          style={{
            width: canvasWidth,
            height: canvasHeight,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            position: "relative",
            overflow: "hidden",
            backgroundImage: `url(${backgroundSrc})`,
            backgroundSize: "100% 100%",
          }}
        >
          {visibleLayers.map((layer) => {
            const isSelected = layer.id === selectedId;
            const resolvedText =
              layer.type === "placeholder"
                ? resolvePlaceholderText(layer.fieldKey)
                : (layer.content ?? "");

            const layout =
              layer.type !== "image"
                ? measureAndLayoutText(
                    resolvedText,
                    layer.width,
                    layer.height,
                    {
                      fontFamily: layer.styles.fontFamily,
                      fontSizePx: layer.styles.fontSizePx ?? 48,
                      minFontSizePx: layer.styles.minFontSizePx,
                      maxLines: layer.styles.maxLines,
                      fontWeight: layer.styles.fontWeight,
                      fontStyle: layer.styles.fontStyle,
                      lineHeight: layer.styles.lineHeight,
                      letterSpacing: layer.styles.letterSpacing,
                      textAlign: layer.styles.textAlign,
                      verticalAlign: layer.styles.verticalAlign,
                      overflowMode: layer.styles.overflowMode,
                      overflow_behavior: layer.styles.overflow_behavior,
                    },
                  )
                : null;

            const imageSrc =
              layer.type === "image" ? resolveImageSrc(layer.content) : null;

            return (
              <div
                key={layer.id}
                onPointerDown={(e) => startDrag(e, layer)}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(layer.id);
                }}
                style={{
                  position: "absolute",
                  left: layer.posX,
                  top: layer.posY,
                  width: layer.width,
                  height: layer.height,
                  transform: `rotate(${layer.rotation}deg)`,
                  cursor: disabled || layer.isLocked ? "default" : "move",
                  outline: isSelected
                    ? "3px solid var(--main)"
                    : "1px dashed rgba(37, 99, 235, 0.45)",
                  outlineOffset: isSelected ? "2px" : "0px",
                  opacity: layer.styles.opacity ?? 1,
                  userSelect: "none",
                }}
              >
                {layer.type === "image" && imageSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={imageSrc}
                    alt={layer.styles.assetFileName ?? "Image layer"}
                    className="pointer-events-none h-full w-full"
                    style={{ objectFit: layer.styles.objectFit ?? "contain" }}
                  />
                ) : layout ? (
                  <div
                    data-font-rev={fontLoadRevision}
                    style={{
                      position: "relative",
                      width: "100%",
                      height: "100%",
                      fontFamily: resolvePreviewFontFamily(
                        layer.styles.fontFamily,
                      ),
                      fontSize: layout.finalFontSize,
                      fontWeight: layer.styles.fontWeight ?? 600,
                      fontStyle: layer.styles.fontStyle ?? "normal",
                      color: layer.styles.color ?? "#111827",
                      lineHeight: `${layout.lineHeightPx}px`,
                      textAlign: layer.styles.textAlign ?? "center",
                    }}
                  >
                    {layout.measuredLines.map((line, i) => (
                      <div
                        key={i}
                        style={{
                          position: "absolute",
                          left: 0,
                          right: 0,
                          top: line.y - layout.lineHeightPx / 2,
                          whiteSpace: "pre",
                        }}
                      >
                        {line.text}
                      </div>
                    ))}
                    </div>
                  ) : null}

                  {/* Interactive 8-point mouse resize handles on selected unlocked layer */}
                  {isSelected && !disabled && !layer.isLocked && onResizeLayer ? (
                    <>
                      {RESIZE_HANDLES.map(({ handle, label, cursor, left, top }) => {
                        const handleSizePx = Math.max(10, Math.round(12 / scale));
                        const borderPx = Math.max(1.5, 2 / scale);
                        return (
                          <button
                            key={handle}
                            type="button"
                            aria-label={`${label} (${layer.type === "image" ? "drag corner to scale proportionally, hold Shift to stretch" : "drag to resize"})`}
                            title={
                              isCornerResizeHandle(handle) && layer.type === "image"
                                ? "Drag to resize (keeps aspect ratio; hold Shift to stretch freely)"
                                : "Drag to resize"
                            }
                            onPointerDown={(e) => startResize(e, layer, handle)}
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              position: "absolute",
                              left,
                              top,
                              width: handleSizePx,
                              height: handleSizePx,
                              transform: "translate(-50%, -50%)",
                              borderWidth: borderPx,
                              borderStyle: "solid",
                              borderColor: "var(--border)",
                              backgroundColor: "var(--secondary-background)",
                              cursor,
                              zIndex: 30,
                              touchAction: "none",
                            }}
                            className="rounded-[2px] transition-colors hover:bg-main focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        );
                      })}
                      {resizingState?.id === layer.id ? (
                        <div
                          aria-live="polite"
                          style={{
                            position: "absolute",
                            left: "50%",
                            top: "100%",
                            transform: `translate(-50%, ${Math.round(10 / scale)}px) scale(${1 / scale})`,
                            transformOrigin: "top center",
                            zIndex: 40,
                          }}
                          className="pointer-events-none whitespace-nowrap rounded-base border-2 border-border bg-main px-2 py-0.5 font-mono text-[11px] font-heading text-main-foreground shadow-shadow"
                        >
                          {resizingState.width} × {resizingState.height} px
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </div>
              );
            })}
        </div>
      </div>

      {/* Drag-and-Drop Overlay */}
      {isDragOver && !dropDisabled ? (
        <div
          aria-live="polite"
          className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-2 rounded-base border-2 border-dashed border-border bg-main/90 p-6 text-center text-main-foreground shadow-shadow"
        >
          <UploadCloudIcon className="size-8" aria-hidden="true" />
          <p className="font-heading text-sm">Drop images to add layers</p>
          <p className="text-xs opacity-90">
            PNG, JPEG, or WebP files placed at the drop position
          </p>
        </div>
      ) : null}

      {/* Non-blocking Upload Busy Indicator */}
      {uploadingImage ? (
        <div
          aria-live="polite"
          className="pointer-events-none absolute right-4 bottom-4 z-20 rounded-base border-2 border-border bg-main px-3 py-1.5 font-heading text-xs text-main-foreground shadow-shadow"
        >
          Uploading image…
        </div>
      ) : null}
    </div>
  );
}
