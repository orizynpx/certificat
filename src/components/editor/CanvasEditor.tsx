"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  DesignElementStyles,
  DesignElementType,
  ExportFormat,
  TextHorizontalAlign,
  TextOverflowMode,
  TextVerticalAlign,
} from "@/db/schema";
import { ExportModal } from "@/components/export/ExportModal";
import { ExportStatusModal } from "@/components/export/ExportStatusModal";
import { measureAndLayoutText } from "@/lib/rendering/text-measurement";
import { autoSaveDesignAction } from "@/server/actions/auto-save";

const AUTO_SAVE_DEBOUNCE_MS = 1500;

export interface EditorElement {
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
}

export interface CanvasEditorProps {
  designId: string;
  title: string;
  backgroundSrc: string;
  canvasWidth: number;
  canvasHeight: number;
  initialElements?: EditorElement[];
  initialUpdatedAt?: string;
  autoSaveEnabled?: boolean;
  onElementsChange?: (elements: EditorElement[]) => void;
  onSaved?: (saved: { updatedAt: string; thumbnailUrl: string | null }) => void;
}

const DEFAULT_TEXT_STYLES: DesignElementStyles = {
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

export function CanvasEditor({
  designId,
  title,
  backgroundSrc,
  canvasWidth,
  canvasHeight,
  initialElements = [],
  initialUpdatedAt,
  autoSaveEnabled,
  onElementsChange,
  onSaved,
}: CanvasEditorProps) {
  const isAutoSaveActive = autoSaveEnabled ?? Boolean(initialUpdatedAt);

  const [designTitle, setDesignTitle] = useState(title);
  const [elements, setElements] = useState<EditorElement[]>(initialElements);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialElements[0]?.id ?? null,
  );
  const [sampleData, setSampleData] = useState<Record<string, string>>({
    recipient_name: "Alex Morgan",
  });
  const [exportFormat, setExportFormat] = useState<ExportFormat>("png");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [bulkExportOpen, setBulkExportOpen] = useState(false);
  const [exportStatusOpen, setExportStatusOpen] = useState(false);
  const [trackedExportJobId, setTrackedExportJobId] = useState<string | null>(
    null,
  );

  const [saveStatus, setSaveStatus] = useState<
    "idle" | "dirty" | "saving" | "saved" | "error" | "conflict"
  >(isAutoSaveActive ? "saved" : "idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const expectedUpdatedAtRef = useRef<string | null>(initialUpdatedAt ?? null);
  const latestElementsRef = useRef<EditorElement[]>(initialElements);
  const latestTitleRef = useRef<string>(title);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveInFlightRef = useRef(false);
  const needsFollowUpSaveRef = useRef(false);
  const hasConflictRef = useRef(false);

  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState<number>(800);

  const flushAutoSave = useCallback(async () => {
    if (
      !isAutoSaveActive ||
      hasConflictRef.current ||
      !expectedUpdatedAtRef.current
    ) {
      return;
    }

    if (saveInFlightRef.current) {
      needsFollowUpSaveRef.current = true;
      return;
    }

    saveInFlightRef.current = true;
    try {
      do {
        needsFollowUpSaveRef.current = false;
        const expectedUpdatedAt = expectedUpdatedAtRef.current;
        if (hasConflictRef.current || !expectedUpdatedAt) {
          break;
        }

        setSaveStatus("saving");
        setSaveError(null);

        const result = await autoSaveDesignAction({
          designId,
          title: latestTitleRef.current.trim() || "Untitled Design",
          expectedUpdatedAt,
          elements: latestElementsRef.current,
        });

        if (result.ok) {
          const nextUpdatedAt =
            result.design.updatedAt instanceof Date
              ? result.design.updatedAt.toISOString()
              : String(result.design.updatedAt);
          expectedUpdatedAtRef.current = nextUpdatedAt;
          onSaved?.({
            updatedAt: nextUpdatedAt,
            thumbnailUrl: result.design.thumbnailUrl,
          });
          if (!needsFollowUpSaveRef.current) {
            setSaveStatus("saved");
          }
        } else if (result.status === 409) {
          hasConflictRef.current = true;
          needsFollowUpSaveRef.current = false;
          if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
          }
          setSaveStatus("conflict");
          setConflictMessage(result.error);
          break;
        } else {
          needsFollowUpSaveRef.current = false;
          setSaveStatus("error");
          setSaveError(result.error);
          break;
        }
      } while (needsFollowUpSaveRef.current);
    } catch {
      needsFollowUpSaveRef.current = false;
      setSaveStatus("error");
      setSaveError("Failed to auto-save changes.");
    } finally {
      saveInFlightRef.current = false;
    }
  }, [designId, isAutoSaveActive, onSaved]);

  const scheduleAutoSave = useCallback(
    (nextElements: EditorElement[], nextTitle: string) => {
      latestElementsRef.current = nextElements;
      latestTitleRef.current = nextTitle;

      if (
        !isAutoSaveActive ||
        hasConflictRef.current ||
        !expectedUpdatedAtRef.current
      ) {
        return;
      }

      setSaveStatus("dirty");
      setSaveError(null);

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void flushAutoSave();
      }, AUTO_SAVE_DEBOUNCE_MS);
    },
    [flushAutoSave, isAutoSaveActive],
  );

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (saveStatus !== "dirty" && saveStatus !== "saving") {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [saveStatus]);

  useEffect(() => {
    const node = stageWrapperRef.current;
    if (!node) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry && entry.contentRect.width > 0) {
        setStageWidth(entry.contentRect.width);
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Intrinsic pixel coordinate scale factor (Principle IV)
  const scale = useMemo(
    () => Math.min(1, stageWidth / Math.max(1, canvasWidth)),
    [stageWidth, canvasWidth],
  );

  const selectedElement = useMemo(
    () => elements.find((el) => el.id === selectedId) ?? null,
    [elements, selectedId],
  );

  const placeholderKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const el of elements) {
      if (el.type === "placeholder" && el.fieldKey) {
        keys.add(el.fieldKey);
      }
    }
    return Array.from(keys);
  }, [elements]);

  function commitElements(next: EditorElement[]) {
    setElements(next);
    onElementsChange?.(next);
    scheduleAutoSave(next, latestTitleRef.current);
  }

  function handleTitleChange(nextTitle: string) {
    setDesignTitle(nextTitle);
    scheduleAutoSave(latestElementsRef.current, nextTitle);
  }

  function addElement(type: DesignElementType) {
    const id = crypto.randomUUID();
    const defaultWidth = Math.round(canvasWidth * 0.45);
    const defaultHeight = Math.round(canvasHeight * 0.12);
    const newEl: EditorElement = {
      id,
      type,
      fieldKey: type === "placeholder" ? "recipient_name" : null,
      content: type === "static_text" ? "Certificate of Achievement" : null,
      posX: Math.round((canvasWidth - defaultWidth) / 2),
      posY: Math.round((canvasHeight - defaultHeight) / 2),
      width: defaultWidth,
      height: defaultHeight,
      rotation: 0,
      zIndex: elements.length,
      isLocked: false,
      isVisible: true,
      styles: { ...DEFAULT_TEXT_STYLES },
    };
    commitElements([...elements, newEl]);
    setSelectedId(id);
  }

  function updateElement(id: string, patch: Partial<EditorElement>) {
    commitElements(
      elements.map((el) => (el.id === id ? { ...el, ...patch } : el)),
    );
  }

  function updateElementStyles(id: string, patch: Partial<DesignElementStyles>) {
    commitElements(
      elements.map((el) =>
        el.id === id ? { ...el, styles: { ...el.styles, ...patch } } : el,
      ),
    );
  }

  function removeElement(id: string) {
    const next = elements.filter((el) => el.id !== id);
    commitElements(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? null);
    }
  }

  function startDrag(
    event: React.PointerEvent<HTMLDivElement>,
    element: EditorElement,
  ) {
    if (element.isLocked) return;
    event.stopPropagation();
    setSelectedId(element.id);

    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const originX = element.posX;
    const originY = element.posY;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startClientX) / scale;
      const dy = (moveEvent.clientY - startClientY) / scale;
      updateElement(element.id, {
        posX: Math.round(originX + dx),
        posY: Math.round(originY + dy),
      });
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }

  async function handleSingleExport() {
    setExportError(null);
    setExporting(true);
    try {
      const response = await fetch(`/api/designs/${designId}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: exportFormat,
          sampleData,
          elements,
        }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(body.error ?? "Export failed.");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${designTitle.replace(/[^a-z0-9-_]+/gi, "_")}.${exportFormat}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Failed to export design.",
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Top Editor Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label="Design title"
            value={designTitle}
            onChange={(e) => handleTitleChange(e.target.value)}
            disabled={saveStatus === "conflict"}
            className="mr-1 w-44 rounded border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold hover:border-neutral-300 focus:border-neutral-900 focus:outline-none disabled:opacity-60 dark:hover:border-neutral-700 dark:focus:border-neutral-100"
          />
          <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
            {canvasWidth} × {canvasHeight} px
          </span>
          {isAutoSaveActive ? (
            <span
              aria-live="polite"
              className="rounded px-2 py-0.5 text-xs font-medium text-neutral-500 dark:text-neutral-400"
            >
              {saveStatus === "saving"
                ? "Saving..."
                : saveStatus === "dirty"
                  ? "Unsaved changes"
                  : saveStatus === "saved"
                    ? "Saved"
                    : saveStatus === "conflict"
                      ? "Conflict — reload required"
                      : saveStatus === "error"
                        ? "Save failed"
                        : null}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => addElement("placeholder")}
            disabled={saveStatus === "conflict"}
            className="rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
          >
            + Placeholder
          </button>
          <button
            type="button"
            onClick={() => addElement("static_text")}
            disabled={saveStatus === "conflict"}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            + Static Text
          </button>
          <button
            type="button"
            onClick={() => addElement("image")}
            disabled={saveStatus === "conflict"}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            + Image Overlay
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Export format"
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
            className="rounded-md border border-neutral-300 bg-transparent px-2.5 py-1.5 text-xs dark:border-neutral-700"
          >
            <option value="png">PNG (intrinsic px)</option>
            <option value="jpeg">JPEG (intrinsic px)</option>
            <option value="pdf">PDF (96 DPI)</option>
          </select>
          <button
            type="button"
            onClick={handleSingleExport}
            disabled={exporting}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {exporting ? "Exporting..." : "Export Single"}
          </button>
          <button
            type="button"
            onClick={() => setBulkExportOpen(true)}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
          >
            Bulk Export (ZIP)
          </button>
          <button
            type="button"
            onClick={() => setExportStatusOpen(true)}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            Export Jobs
          </button>
        </div>
      </div>

      {conflictMessage ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
        >
          <span>{conflictMessage}</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 dark:bg-amber-200 dark:text-amber-950 dark:hover:bg-amber-100"
          >
            Reload to continue
          </button>
        </div>
      ) : null}

      {saveError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300"
        >
          <span>{saveError}</span>
          <button
            type="button"
            onClick={() => void flushAutoSave()}
            className="text-xs font-medium underline"
          >
            Retry save
          </button>
        </div>
      ) : null}

      {exportError ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
          {exportError}
        </p>
      ) : null}

      {/* Main Canvas + Inspector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
        {/* Scaled Intrinsic Canvas Stage */}
        <div
          ref={stageWrapperRef}
          className="flex items-start justify-center overflow-auto rounded-lg border border-neutral-200 bg-neutral-100 p-4 dark:border-neutral-800 dark:bg-neutral-950"
          onClick={() => setSelectedId(null)}
        >
          <div
            style={{
              width: canvasWidth * scale,
              height: canvasHeight * scale,
              position: "relative",
            }}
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
              {elements
                .filter((el) => el.isVisible)
                .sort((a, b) => a.zIndex - b.zIndex)
                .map((el) => {
                  const isSelected = el.id === selectedId;
                  const resolvedText =
                    el.type === "placeholder"
                      ? (sampleData[el.fieldKey ?? ""] ??
                        `{${el.fieldKey ?? "field"}}`)
                      : (el.content ?? "");

                  const layout =
                    el.type !== "image"
                      ? measureAndLayoutText(resolvedText, el.width, el.height, {
                          fontFamily: el.styles.fontFamily,
                          fontSizePx: el.styles.fontSizePx ?? 48,
                          minFontSizePx: el.styles.minFontSizePx,
                          fontWeight: el.styles.fontWeight,
                          fontStyle: el.styles.fontStyle,
                          lineHeight: el.styles.lineHeight,
                          letterSpacing: el.styles.letterSpacing,
                          textAlign: el.styles.textAlign,
                          verticalAlign: el.styles.verticalAlign,
                          overflowMode: el.styles.overflowMode,
                        })
                      : null;

                  return (
                    <div
                      key={el.id}
                      onPointerDown={(e) => startDrag(e, el)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(el.id);
                      }}
                      style={{
                        position: "absolute",
                        left: el.posX,
                        top: el.posY,
                        width: el.width,
                        height: el.height,
                        transform: `rotate(${el.rotation}deg)`,
                        cursor: el.isLocked ? "default" : "move",
                        outline: isSelected
                          ? "2px solid #2563eb"
                          : "1px dashed rgba(37, 99, 235, 0.35)",
                        opacity: el.styles.opacity ?? 1,
                        userSelect: "none",
                      }}
                    >
                      {el.type === "image" && el.content ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={el.content}
                          alt="Overlay"
                          className="h-full w-full pointer-events-none"
                          style={{ objectFit: el.styles.objectFit ?? "contain" }}
                        />
                      ) : layout ? (
                        <div
                          style={{
                            position: "relative",
                            width: "100%",
                            height: "100%",
                            fontFamily: el.styles.fontFamily ?? "sans-serif",
                            fontSize: layout.finalFontSize,
                            fontWeight: el.styles.fontWeight ?? 600,
                            fontStyle: el.styles.fontStyle ?? "normal",
                            color: el.styles.color ?? "#111827",
                            lineHeight: `${layout.lineHeightPx}px`,
                            textAlign: el.styles.textAlign ?? "center",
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
                    </div>
                  );
                })}
            </div>
          </div>
        </div>

        {/* Right Sidebar: Preview Data & Element Properties */}
        <aside className="space-y-4 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          {placeholderKeys.length > 0 ? (
            <div className="space-y-2 border-b border-neutral-200 pb-4 dark:border-neutral-800">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Sample Preview Data
              </h2>
              {placeholderKeys.map((key) => (
                <div key={key} className="space-y-1">
                  <label className="block font-mono text-xs text-neutral-600 dark:text-neutral-400">
                    {`{${key}}`}
                  </label>
                  <input
                    type="text"
                    value={sampleData[key] ?? ""}
                    onChange={(e) =>
                      setSampleData((prev) => ({
                        ...prev,
                        [key]: e.target.value,
                      }))
                    }
                    className="w-full rounded border border-neutral-300 bg-transparent px-2 py-1 text-xs dark:border-neutral-700"
                  />
                </div>
              ))}
            </div>
          ) : null}

          {selectedElement ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Selected Layer ({selectedElement.type})
                </h2>
                <button
                  type="button"
                  onClick={() => removeElement(selectedElement.id)}
                  className="text-xs font-medium text-red-600 hover:underline"
                >
                  Delete
                </button>
              </div>

              {selectedElement.type === "placeholder" ? (
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Field Key</label>
                  <input
                    type="text"
                    value={selectedElement.fieldKey ?? ""}
                    onChange={(e) =>
                      updateElement(selectedElement.id, {
                        fieldKey: e.target.value,
                      })
                    }
                    className="w-full rounded border border-neutral-300 bg-transparent px-2 py-1 font-mono text-xs dark:border-neutral-700"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="block text-xs font-medium">
                    {selectedElement.type === "image" ? "Image URL" : "Text"}
                  </label>
                  <input
                    type="text"
                    value={selectedElement.content ?? ""}
                    onChange={(e) =>
                      updateElement(selectedElement.id, {
                        content: e.target.value,
                      })
                    }
                    className="w-full rounded border border-neutral-300 bg-transparent px-2 py-1 text-xs dark:border-neutral-700"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {(["posX", "posY", "width", "height", "rotation"] as const).map(
                  (prop) => (
                    <div key={prop} className="space-y-1">
                      <label className="block text-xs text-neutral-500">
                        {prop}
                      </label>
                      <input
                        type="number"
                        value={selectedElement[prop]}
                        onChange={(e) =>
                          updateElement(selectedElement.id, {
                            [prop]: Number(e.target.value),
                          })
                        }
                        className="w-full rounded border border-neutral-300 bg-transparent px-2 py-1 text-xs dark:border-neutral-700"
                      />
                    </div>
                  ),
                )}
              </div>

              {selectedElement.type !== "image" ? (
                <div className="space-y-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="block text-xs text-neutral-500">
                        Font Size (px)
                      </label>
                      <input
                        type="number"
                        min={6}
                        value={selectedElement.styles.fontSizePx ?? 48}
                        onChange={(e) =>
                          updateElementStyles(selectedElement.id, {
                            fontSizePx: Number(e.target.value),
                          })
                        }
                        className="w-full rounded border border-neutral-300 bg-transparent px-2 py-1 text-xs dark:border-neutral-700"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs text-neutral-500">
                        Color
                      </label>
                      <input
                        type="color"
                        value={selectedElement.styles.color ?? "#111827"}
                        onChange={(e) =>
                          updateElementStyles(selectedElement.id, {
                            color: e.target.value,
                          })
                        }
                        className="h-7 w-full rounded border border-neutral-300 bg-transparent dark:border-neutral-700"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="block text-xs text-neutral-500">
                        Align
                      </label>
                      <select
                        value={selectedElement.styles.textAlign ?? "center"}
                        onChange={(e) =>
                          updateElementStyles(selectedElement.id, {
                            textAlign: e.target.value as TextHorizontalAlign,
                          })
                        }
                        className="w-full rounded border border-neutral-300 bg-transparent px-2 py-1 text-xs dark:border-neutral-700"
                      >
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs text-neutral-500">
                        Vertical
                      </label>
                      <select
                        value={selectedElement.styles.verticalAlign ?? "middle"}
                        onChange={(e) =>
                          updateElementStyles(selectedElement.id, {
                            verticalAlign: e.target.value as TextVerticalAlign,
                          })
                        }
                        className="w-full rounded border border-neutral-300 bg-transparent px-2 py-1 text-xs dark:border-neutral-700"
                      >
                        <option value="top">Top</option>
                        <option value="middle">Middle</option>
                        <option value="bottom">Bottom</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs text-neutral-500">
                      Overflow Mode
                    </label>
                    <select
                      value={
                        selectedElement.styles.overflowMode ??
                        "wrap_then_shrink"
                      }
                      onChange={(e) =>
                        updateElementStyles(selectedElement.id, {
                          overflowMode: e.target.value as TextOverflowMode,
                        })
                      }
                      className="w-full rounded border border-neutral-300 bg-transparent px-2 py-1 text-xs dark:border-neutral-700"
                    >
                      <option value="wrap_then_shrink">Wrap then shrink</option>
                      <option value="shrink_to_fit">Shrink to fit</option>
                      <option value="wrap">Wrap</option>
                      <option value="truncate">Truncate</option>
                      <option value="overflow">Overflow</option>
                    </select>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-neutral-500">
              Select a layer on the canvas or add a new element from the
              toolbar.
            </p>
          )}
        </aside>
      </div>

      <ExportModal
        open={bulkExportOpen}
        onClose={() => setBulkExportOpen(false)}
        designId={designId}
        designTitle={designTitle}
        placeholderKeys={placeholderKeys}
        onJobStarted={({ jobId }) => {
          setTrackedExportJobId(jobId);
        }}
      />

      <ExportStatusModal
        open={exportStatusOpen}
        onClose={() => setExportStatusOpen(false)}
        jobId={trackedExportJobId}
        designId={designId}
        designTitle={designTitle}
      />
    </div>
  );
}
