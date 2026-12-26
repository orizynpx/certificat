"use client";

import {
  AlertCircleIcon,
  AlertTriangleIcon,
  ArrowLeftIcon,
  DatabaseIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DatasetPanel } from "@/components/editor/DatasetPanel";
import {
  DatasetProvider,
  useDataset,
} from "@/components/editor/DatasetProvider";
import {
  EditorToolbar,
  type EditorSaveStatus,
} from "@/components/editor/EditorToolbar";
import {
  LayerCanvas,
  type CanvasDropPayload,
} from "@/components/editor/LayerCanvas";
import { LayerInspector } from "@/components/editor/LayerInspector";
import { LayersPanel } from "@/components/editor/LayersPanel";
import { useEditorFonts } from "@/components/editor/useEditorFonts";
import { useImageLayerUpload } from "@/components/editor/useImageLayerUpload";
import { ExportModal } from "@/components/export/ExportModal";
import { ExportStatusModal } from "@/components/export/ExportStatusModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { DesignElementStyles, ExportFormat } from "@/db/schema";
import {
  computeDropLayerGeometry,
  createDefaultTextLayer,
  createUploadedImageLayer,
  deriveLayerLabel,
  derivePlaceholderKeys,
  moveLayer,
  normalizeZIndexes,
  sortLayersForPanel,
  type LayerElement,
} from "@/lib/editor/layers";
import { formatDisplayRowCount } from "@/lib/datasets/row-count-display";
import { autoSaveDesignAction } from "@/server/actions/auto-save";

const AUTO_SAVE_DEBOUNCE_MS = 1500;

export type EditorElement = LayerElement;

export interface CanvasEditorProps {
  designId: string;
  title: string;
  backgroundSrc: string;
  canvasWidth: number;
  canvasHeight: number;
  initialElements?: EditorElement[];
  initialUpdatedAt?: string;
  autoSaveEnabled?: boolean;
  showBackToDashboard?: boolean;
  onElementsChange?: (elements: EditorElement[]) => void;
  onSaved?: (saved: { updatedAt: string; thumbnailUrl: string | null }) => void;
}

interface CanvasEditorWorkspaceProps {
  designId: string;
  backgroundSrc: string;
  canvasWidth: number;
  canvasHeight: number;
  designTitle: string;
  elements: EditorElement[];
  selectedId: string | null;
  layerAnnouncement: string | null;
  isAutoSaveActive: boolean;
  saveStatus: EditorSaveStatus;
  saveError: string | null;
  conflictMessage: string | null;
  onTitleChange: (nextTitle: string) => void;
  onSelectLayer: (id: string | null) => void;
  onAddTextLayer: (type: "placeholder" | "static_text") => void;
  onUpdateElement: (id: string, patch: Partial<EditorElement>) => void;
  onUpdateElementStyles: (
    id: string,
    patch: Partial<DesignElementStyles>,
  ) => void;
  onMoveLayer: (id: string, direction: "up" | "down") => void;
  onToggleVisible: (id: string) => void;
  onToggleLock: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onAppendImageLayers: (
    assets: Array<{
      fileUrl: string;
      naturalWidth: number;
      naturalHeight: number;
      originalName?: string;
      geometryOverride?: ReturnType<typeof computeDropLayerGeometry>;
    }>,
  ) => void;
  onRetrySave: () => void;
}

function CanvasEditorWorkspace({
  designId,
  backgroundSrc,
  canvasWidth,
  canvasHeight,
  designTitle,
  elements,
  selectedId,
  layerAnnouncement,
  isAutoSaveActive,
  saveStatus,
  saveError,
  conflictMessage,
  onTitleChange,
  onSelectLayer,
  onAddTextLayer,
  onUpdateElement,
  onUpdateElementStyles,
  onMoveLayer,
  onToggleVisible,
  onToggleLock,
  onDeleteLayer,
  onAppendImageLayers,
  onRetrySave,
}: CanvasEditorWorkspaceProps) {
  const { state: datasetState, validation, hasData, clearDataset } = useDataset();
  const { uploading, uploadError, clearUploadError, uploadImageFiles } =
    useImageLayerUpload(designId);
  const {
    builtInFonts,
    customFonts,
    uploading: uploadingFont,
    deletingId: deletingFontId,
    error: fontError,
    fontLoadRevision,
    clearError: clearFontError,
    uploadFont,
    deleteFont,
  } = useEditorFonts();

  const [sidebarTab, setSidebarTab] = useState<"inspector" | "data">(
    "inspector",
  );
  const [exportFormat, setExportFormat] = useState<ExportFormat>("png");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [bulkExportOpen, setBulkExportOpen] = useState(false);
  const [exportStatusOpen, setExportStatusOpen] = useState(false);
  const [trackedExportJobId, setTrackedExportJobId] = useState<string | null>(
    null,
  );

  const isConflict = saveStatus === "conflict";
  // T039: Gate Export Single and Bulk Export whenever dataset data exists and is invalid
  const exportBlocked = hasData && !validation.valid;
  const exportBlockedReason = exportBlocked
    ? "Fix dataset validation errors or clear the dataset in the Data tab before exporting."
    : null;

  const selectedElement = useMemo(
    () => elements.find((el) => el.id === selectedId) ?? null,
    [elements, selectedId],
  );

  const resolvePlaceholderText = useCallback(
    (fieldKey: string | null) => {
      const trimmed = fieldKey?.trim() ?? "";
      if (!trimmed) return "{field}";
      const sample = datasetState.manualSampleData[trimmed];
      return sample !== undefined && sample.length > 0
        ? sample
        : `{${trimmed}}`;
    },
    [datasetState.manualSampleData],
  );

  const handleSelectImageFiles = useCallback(
    async (files: File[]) => {
      if (isConflict || files.length === 0) return;
      const result = await uploadImageFiles(files);
      if (result.uploaded.length === 0) return;

      onAppendImageLayers(
        result.uploaded.map((asset) => ({
          fileUrl: asset.fileUrl,
          naturalWidth: asset.width,
          naturalHeight: asset.height,
          originalName: asset.originalName,
        })),
      );
    },
    [isConflict, onAppendImageLayers, uploadImageFiles],
  );

  const handleDropFiles = useCallback(
    async (payload: CanvasDropPayload) => {
      if (isConflict || bulkExportOpen || exportStatusOpen) return;
      const result = await uploadImageFiles(payload.files);
      if (result.uploaded.length === 0) return;

      onAppendImageLayers(
        result.uploaded.map((asset, index) => ({
          fileUrl: asset.fileUrl,
          naturalWidth: asset.width,
          naturalHeight: asset.height,
          originalName: asset.originalName,
          geometryOverride: computeDropLayerGeometry({
            canvasWidth,
            canvasHeight,
            scale: payload.scale,
            rect: payload.rect,
            clientX: payload.clientX + index * 16,
            clientY: payload.clientY + index * 16,
            naturalWidth: asset.width,
            naturalHeight: asset.height,
          }),
        })),
      );
    },
    [
      bulkExportOpen,
      canvasHeight,
      canvasWidth,
      exportStatusOpen,
      isConflict,
      onAppendImageLayers,
      uploadImageFiles,
    ],
  );

  async function handleSingleExport() {
    if (exportBlocked) return;
    setExportError(null);
    setExporting(true);
    try {
      const response = await fetch(`/api/designs/${designId}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: exportFormat,
          sampleData: datasetState.manualSampleData,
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
      link.download = `${designTitle.replace(/[^a-z0-9-_]+/gi, "_") || "certificate"}.${exportFormat}`;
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
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Top Unified Editor Toolbar (T017 & T025) */}
      <EditorToolbar
        title={designTitle}
        canvasWidth={canvasWidth}
        canvasHeight={canvasHeight}
        autoSaveActive={isAutoSaveActive}
        saveStatus={saveStatus}
        exportFormat={exportFormat}
        exportingSingle={exporting}
        exportDisabled={exportBlocked}
        exportDisabledReason={exportBlockedReason}
        uploadingImage={uploading}
        onTitleChange={onTitleChange}
        onAddTextLayer={onAddTextLayer}
        onSelectImageFiles={(files) => void handleSelectImageFiles(files)}
        onExportFormatChange={setExportFormat}
        onExportSingle={() => void handleSingleExport()}
        onOpenBulkExport={() => {
          if (!exportBlocked) setBulkExportOpen(true);
        }}
        onOpenExportJobs={() => setExportStatusOpen(true)}
      />

      {/* Conflict Alert (409) */}
      {conflictMessage ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-chart-3/40 px-4 py-3 text-sm text-foreground shadow-shadow"
        >
          <div className="flex items-center gap-2 font-heading">
            <AlertTriangleIcon className="size-4 shrink-0" aria-hidden="true" />
            <span>{conflictMessage}</span>
          </div>
          <Button
            type="button"
            variant="default"
            size="xs"
            onClick={() => window.location.reload()}
          >
            Reload to continue
          </Button>
        </div>
      ) : null}

      {/* Auto-save Error Alert */}
      {saveError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-base border-2 border-destructive bg-destructive/15 px-4 py-2.5 text-sm text-foreground shadow-shadow"
        >
          <div className="flex items-center gap-2">
            <AlertCircleIcon
              className="size-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <span>{saveError}</span>
          </div>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={onRetrySave}
          >
            Retry save
          </Button>
        </div>
      ) : null}

      {/* Image Layer Upload Error Alert (T025 & T026) */}
      {uploadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-base border-2 border-destructive bg-destructive/15 px-4 py-2.5 text-sm text-foreground shadow-shadow"
        >
          <div className="flex items-center gap-2">
            <AlertCircleIcon
              className="size-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <span>{uploadError}</span>
          </div>
          <Button
            type="button"
            variant="neutral"
            size="icon-xs"
            onClick={clearUploadError}
            aria-label="Dismiss upload error"
          >
            <XIcon />
          </Button>
        </div>
      ) : null}

      {/* Dataset Validation Blocking Export Banner (T039) */}
      {exportBlocked ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-destructive bg-destructive/15 px-4 py-2.5 text-xs text-foreground shadow-shadow"
        >
          <div className="flex items-start gap-2">
            <AlertCircleIcon
              className="mt-0.5 size-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div>
              <p className="font-heading text-destructive">
                Exports are paused until dataset errors are resolved
              </p>
              <p className="mt-0.5 text-foreground/85">
                {validation.errors[0]?.message ??
                  "Fix the issues in the Data tab or clear the dataset to continue exporting."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="default"
              size="xs"
              onClick={() => setSidebarTab("data")}
            >
              Review Data
            </Button>
            <Button
              type="button"
              variant="neutral"
              size="xs"
              onClick={clearDataset}
            >
              Clear Dataset
            </Button>
          </div>
        </div>
      ) : null}

      {/* Placeholder Schema Sync Warning Banner (T038) */}
      {datasetState.syncWarning && !exportBlocked ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-base border-2 border-border bg-chart-3/30 px-4 py-2 text-xs text-foreground shadow-shadow"
        >
          <div className="flex items-center gap-2">
            <AlertTriangleIcon className="size-4 shrink-0" aria-hidden="true" />
            <span>{datasetState.syncWarning}</span>
          </div>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={() => setSidebarTab("data")}
          >
            Open Data tab
          </Button>
        </div>
      ) : null}

      {/* Single Export Error Alert */}
      {exportError ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-base border-2 border-destructive bg-destructive/15 px-4 py-2.5 text-sm text-foreground shadow-shadow"
        >
          <AlertCircleIcon
            className="size-4 shrink-0 text-destructive"
            aria-hidden="true"
          />
          <span>{exportError}</span>
        </div>
      ) : null}

      {/* Unified Layer Workspace: Layers Panel | Canvas Stage | Inspector & Data Tabs */}
      <div className="grid grid-cols-1 gap-4 pb-1 pr-1 lg:min-h-0 lg:flex-1 lg:grid-cols-[240px_minmax(0,1fr)_320px] lg:overflow-hidden xl:grid-cols-[260px_minmax(0,1fr)_340px]">
        {/* Left: Layers Panel (T014) */}
        <div className="lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pb-1 lg:pr-1 scrollbar">
          <LayersPanel
            layers={elements}
            selectedId={selectedId}
            disabled={isConflict}
            announcement={layerAnnouncement}
            onSelect={(id) => onSelectLayer(id)}
            onToggleVisible={onToggleVisible}
            onToggleLock={onToggleLock}
            onMove={onMoveLayer}
            onDelete={onDeleteLayer}
          />
        </div>

        {/* Center: Intrinsic Pixel Canvas Stage with Drag-and-Drop (T016 & T026) */}
        <div className="lg:h-full lg:min-h-0 lg:pb-1 lg:pr-1">
          <LayerCanvas
            backgroundSrc={backgroundSrc}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            layers={elements}
            selectedId={selectedId}
            fontLoadRevision={fontLoadRevision}
            disabled={isConflict}
            dropDisabled={isConflict || bulkExportOpen || exportStatusOpen}
            uploadingImage={uploading}
            resolvePlaceholderText={resolvePlaceholderText}
            onSelect={onSelectLayer}
            onMoveLayerPosition={(id, posX, posY) =>
              onUpdateElement(id, { posX, posY })
            }
            onResizeLayer={(id, geometry) => onUpdateElement(id, geometry)}
            onDropFiles={(payload) => void handleDropFiles(payload)}
          />
        </div>

        {/* Right: Tabbed Inspector & Data Sidebar (T015 & T038) */}
        <aside className="rounded-base border-2 border-border bg-secondary-background p-3.5 shadow-shadow lg:h-full lg:min-h-0 lg:overflow-y-auto scrollbar">
          <Tabs
            value={sidebarTab}
            onValueChange={(value) => {
              if (value === "inspector" || value === "data") {
                setSidebarTab(value);
              }
            }}
          >
            <TabsList className="w-full">
              <TabsTrigger value="inspector">
                <SlidersHorizontalIcon />
                <span>Inspector</span>
              </TabsTrigger>
              <TabsTrigger value="data">
                <DatabaseIcon />
                <span>Data</span>
                {exportBlocked ? (
                  <Badge
                    variant="destructive"
                    className="ml-0.5 px-1.5 py-0 text-[10px]"
                  >
                    !
                  </Badge>
                ) : hasData && validation.valid ? (
                  <Badge
                    variant="success"
                    className="ml-0.5 px-1.5 py-0 text-[10px]"
                  >
                    {formatDisplayRowCount(validation.rowCount)}
                  </Badge>
                ) : null}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="inspector" className="pt-1">
              <LayerInspector
                layer={selectedElement}
                allLayers={elements}
                builtInFonts={builtInFonts}
                customFonts={customFonts}
                uploadingFont={uploadingFont}
                deletingFontId={deletingFontId}
                fontError={fontError}
                disabled={isConflict}
                onClearFontError={clearFontError}
                onUploadFont={uploadFont}
                onDeleteFont={deleteFont}
                onUpdateLayer={onUpdateElement}
                onUpdateStyles={onUpdateElementStyles}
                onMove={onMoveLayer}
                onDelete={onDeleteLayer}
              />
            </TabsContent>

            <TabsContent value="data" className="pt-1">
              <DatasetPanel />
            </TabsContent>
          </Tabs>
        </aside>
      </div>

      {/* Bulk Export Modal consuming shared DatasetProvider state (T036 & T037) */}
      <ExportModal
        open={bulkExportOpen}
        onClose={() => setBulkExportOpen(false)}
        designId={designId}
        designTitle={designTitle}
        onJobStarted={({ jobId }) => {
          setTrackedExportJobId(jobId);
        }}
      />

      {/* Export Jobs History & Download Modal */}
      <ExportStatusModal
        open={exportStatusOpen}
        onClose={() => setExportStatusOpen(false)}
        designId={designId}
        designTitle={designTitle}
        jobId={trackedExportJobId}
      />
    </div>
  );
}

/**
 * Unified layer-workspace editor orchestrator (T018, T025, T026, T038, T039).
 *
 * Owns design layers, selection, and 1500ms debounced optimistic-concurrency
 * `autoSaveDesignAction`, and wraps the workspace in `DatasetProvider` fed by
 * live placeholder field keys derived from layers.
 */
export function CanvasEditor({
  designId,
  title,
  backgroundSrc,
  canvasWidth,
  canvasHeight,
  initialElements = [],
  initialUpdatedAt,
  autoSaveEnabled,
  showBackToDashboard = false,
  onElementsChange,
  onSaved,
}: CanvasEditorProps) {
  const router = useRouter();
  const isAutoSaveActive = autoSaveEnabled ?? Boolean(initialUpdatedAt);
  const [navigatingBack, setNavigatingBack] = useState(false);

  const [designTitle, setDesignTitle] = useState(title);
  const [elements, setElements] = useState<EditorElement[]>(() =>
    normalizeZIndexes(initialElements),
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    () => sortLayersForPanel(initialElements)[0]?.id ?? null,
  );
  const [layerAnnouncement, setLayerAnnouncement] = useState<string | null>(
    null,
  );

  const [saveStatus, setSaveStatus] = useState<EditorSaveStatus>(
    isAutoSaveActive ? "saved" : "idle",
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const expectedUpdatedAtRef = useRef<string | null>(initialUpdatedAt ?? null);
  const latestElementsRef = useRef<EditorElement[]>(elements);
  const latestTitleRef = useRef<string>(title);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveInFlightRef = useRef(false);
  const needsFollowUpSaveRef = useRef(false);
  const hasConflictRef = useRef(false);

  const isMountedRef = useRef(true);
  const savePromiseRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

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
      await savePromiseRef.current;
      return;
    }

    saveInFlightRef.current = true;
    const run = (async () => {
      try {
        do {
          needsFollowUpSaveRef.current = false;
          const expectedUpdatedAt = expectedUpdatedAtRef.current;
          if (hasConflictRef.current || !expectedUpdatedAt) {
            break;
          }

          if (isMountedRef.current) {
            setSaveStatus("saving");
            setSaveError(null);
          }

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
            if (isMountedRef.current && !needsFollowUpSaveRef.current) {
              setSaveStatus("saved");
            }
          } else if (result.status === 409) {
            hasConflictRef.current = true;
            needsFollowUpSaveRef.current = false;
            if (debounceTimerRef.current) {
              clearTimeout(debounceTimerRef.current);
              debounceTimerRef.current = null;
            }
            if (isMountedRef.current) {
              setSaveStatus("conflict");
              setConflictMessage(result.error);
            }
            break;
          } else {
            needsFollowUpSaveRef.current = false;
            if (isMountedRef.current) {
              setSaveStatus("error");
              setSaveError(result.error);
            }
            break;
          }
        } while (needsFollowUpSaveRef.current);
      } catch {
        needsFollowUpSaveRef.current = false;
        if (isMountedRef.current) {
          setSaveStatus("error");
          setSaveError("Failed to auto-save changes.");
        }
      } finally {
        saveInFlightRef.current = false;
        savePromiseRef.current = null;
      }
    })();

    savePromiseRef.current = run;
    await run;
  }, [designId, isAutoSaveActive, onSaved]);

  const flushAutoSaveRef = useRef(flushAutoSave);
  useEffect(() => {
    flushAutoSaveRef.current = flushAutoSave;
  }, [flushAutoSave]);

  const handleBackToDashboard = useCallback(async () => {
    if (navigatingBack) return;
    setNavigatingBack(true);
    try {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
        await flushAutoSaveRef.current();
      } else if (saveInFlightRef.current && savePromiseRef.current) {
        await savePromiseRef.current;
      }
    } finally {
      router.push("/dashboard");
      router.refresh();
    }
  }, [navigatingBack, router]);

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
        debounceTimerRef.current = null;
        void flushAutoSaveRef.current();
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

  const commitElements = useCallback(
    (next: EditorElement[]) => {
      setElements(next);
      onElementsChange?.(next);
      scheduleAutoSave(next, latestTitleRef.current);
    },
    [onElementsChange, scheduleAutoSave],
  );

  const handleTitleChange = useCallback(
    (nextTitle: string) => {
      setDesignTitle(nextTitle);
      scheduleAutoSave(latestElementsRef.current, nextTitle);
    },
    [scheduleAutoSave],
  );

  const handleAddTextLayer = useCallback(
    (type: "placeholder" | "static_text") => {
      const current = latestElementsRef.current;
      const created = createDefaultTextLayer(type, current, {
        width: canvasWidth,
        height: canvasHeight,
      });
      const next = normalizeZIndexes([...current, created]);
      commitElements(next);
      setSelectedId(created.id);
      setLayerAnnouncement(`Added ${deriveLayerLabel(created)}`);
    },
    [canvasHeight, canvasWidth, commitElements],
  );

  const handleAppendImageLayers = useCallback(
    (
      assets: Array<{
        fileUrl: string;
        naturalWidth: number;
        naturalHeight: number;
        originalName?: string;
        geometryOverride?: ReturnType<typeof computeDropLayerGeometry>;
      }>,
    ) => {
      if (assets.length === 0) return;
      let next = [...latestElementsRef.current];
      let lastCreated: EditorElement | null = null;

      for (const asset of assets) {
        const created = createUploadedImageLayer(
          {
            fileUrl: asset.fileUrl,
            naturalWidth: asset.naturalWidth,
            naturalHeight: asset.naturalHeight,
            originalName: asset.originalName,
          },
          next,
          { width: canvasWidth, height: canvasHeight },
          asset.geometryOverride,
        );
        next = [...next, created];
        lastCreated = created;
      }

      const normalized = normalizeZIndexes(next);
      commitElements(normalized);
      if (lastCreated) {
        setSelectedId(lastCreated.id);
        setLayerAnnouncement(
          assets.length === 1
            ? `Added ${deriveLayerLabel(lastCreated)}`
            : `Added ${assets.length} image layers`,
        );
      }
    },
    [canvasHeight, canvasWidth, commitElements],
  );

  const handleUpdateElement = useCallback(
    (id: string, patch: Partial<EditorElement>) => {
      const next = latestElementsRef.current.map((el) =>
        el.id === id ? { ...el, ...patch } : el,
      );
      commitElements(next);
    },
    [commitElements],
  );

  const handleUpdateElementStyles = useCallback(
    (id: string, patch: Partial<DesignElementStyles>) => {
      const next = latestElementsRef.current.map((el) =>
        el.id === id ? { ...el, styles: { ...el.styles, ...patch } } : el,
      );
      commitElements(next);
    },
    [commitElements],
  );

  const handleMoveLayer = useCallback(
    (id: string, direction: "up" | "down") => {
      const current = latestElementsRef.current;
      const target = current.find((el) => el.id === id);
      const next = moveLayer(current, id, direction);
      commitElements(next);
      if (target) {
        setLayerAnnouncement(
          `Moved ${deriveLayerLabel(target)} ${direction === "up" ? "forward" : "backward"}`,
        );
      }
    },
    [commitElements],
  );

  const handleToggleVisible = useCallback(
    (id: string) => {
      const current = latestElementsRef.current;
      const target = current.find((el) => el.id === id);
      if (!target) return;
      const nextVisible = !target.isVisible;
      const next = current.map((el) =>
        el.id === id ? { ...el, isVisible: nextVisible } : el,
      );
      commitElements(next);
      setLayerAnnouncement(
        `${nextVisible ? "Shown" : "Hidden"} ${deriveLayerLabel(target)}`,
      );
    },
    [commitElements],
  );

  const handleToggleLock = useCallback(
    (id: string) => {
      const current = latestElementsRef.current;
      const target = current.find((el) => el.id === id);
      if (!target) return;
      const nextLocked = !target.isLocked;
      const next = current.map((el) =>
        el.id === id ? { ...el, isLocked: nextLocked } : el,
      );
      commitElements(next);
      setLayerAnnouncement(
        `${nextLocked ? "Locked" : "Unlocked"} ${deriveLayerLabel(target)}`,
      );
    },
    [commitElements],
  );

  const handleDeleteLayer = useCallback(
    (id: string) => {
      const current = latestElementsRef.current;
      const panelOrder = sortLayersForPanel(current);
      const deletedIdx = panelOrder.findIndex((el) => el.id === id);
      const target = deletedIdx >= 0 ? panelOrder[deletedIdx] : null;
      const remaining = normalizeZIndexes(current.filter((el) => el.id !== id));

      commitElements(remaining);

      if (selectedId === id) {
        const remainingPanelOrder = sortLayersForPanel(remaining);
        const fallback =
          remainingPanelOrder[deletedIdx] ??
          remainingPanelOrder[deletedIdx - 1] ??
          remainingPanelOrder[0] ??
          null;
        setSelectedId(fallback?.id ?? null);
      }

      if (target) {
        setLayerAnnouncement(`Deleted ${deriveLayerLabel(target)}`);
      }
    },
    [commitElements, selectedId],
  );

  const orderedPlaceholderKeys = useMemo(
    () => derivePlaceholderKeys(elements),
    [elements],
  );

  return (
    <DatasetProvider orderedFieldKeys={orderedPlaceholderKeys}>
      <div className="flex flex-col gap-3 lg:h-[calc(100dvh-8.25rem)] lg:overflow-hidden">
        {showBackToDashboard ? (
          <div className="flex shrink-0 items-center justify-between gap-4">
            <Button
              type="button"
              variant="neutral"
              size="sm"
              disabled={navigatingBack}
              onClick={() => void handleBackToDashboard()}
            >
              <ArrowLeftIcon />
              <span>
                {navigatingBack ? "Saving & returning..." : "Back to dashboard"}
              </span>
            </Button>
          </div>
        ) : null}
        <CanvasEditorWorkspace
        designId={designId}
        backgroundSrc={backgroundSrc}
        canvasWidth={canvasWidth}
        canvasHeight={canvasHeight}
        designTitle={designTitle}
        elements={elements}
        selectedId={selectedId}
        layerAnnouncement={layerAnnouncement}
        isAutoSaveActive={isAutoSaveActive}
        saveStatus={saveStatus}
        saveError={saveError}
        conflictMessage={conflictMessage}
        onTitleChange={handleTitleChange}
        onSelectLayer={setSelectedId}
        onAddTextLayer={handleAddTextLayer}
        onUpdateElement={handleUpdateElement}
        onUpdateElementStyles={handleUpdateElementStyles}
        onMoveLayer={handleMoveLayer}
        onToggleVisible={handleToggleVisible}
        onToggleLock={handleToggleLock}
        onDeleteLayer={handleDeleteLayer}
        onAppendImageLayers={handleAppendImageLayers}
        onRetrySave={() => void flushAutoSave()}
      />
      </div>
    </DatasetProvider>
  );
}
