"use client";

import {
  CircleCheckIcon,
  DownloadIcon,
  FolderArchiveIcon,
  LoaderCircleIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DatasetFileUploadControls } from "@/components/editor/DatasetPanel";
import { useDataset } from "@/components/editor/DatasetProvider";
import { PlaceholderDataFields } from "@/components/editor/PlaceholderDataFields";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ExportFormat, ExportJobStatus } from "@/db/schema";
import {
  serializeDatasetToCanonicalCsv,
  validateDatasetState,
} from "@/lib/datasets/dataset-state";
import { formatDisplayRowCount } from "@/lib/datasets/row-count-display";
import type { DatasetValidationIssue } from "@/lib/datasets/validator";
import { cn } from "@/lib/utils";

export interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  designId: string;
  designTitle: string;
  /** Optional legacy prop; authoritative placeholder keys come from `DatasetProvider`. */
  placeholderKeys?: string[];
  onJobStarted?: (job: { jobId: string; totalCount: number }) => void;
}

interface ActiveExportJob {
  id: string;
  format: ExportFormat;
  status: ExportJobStatus;
  processedCount: number;
  totalCount: number;
  errorMessage: string | null;
  downloadUrl: string | null;
  downloadUrls: string[];
  expiresAt: string | null;
}

function formatArchiveExpiry(isoDate: string | null): string | null {
  if (!isoDate) return null;
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function previewOutputFilename(
  pattern: string,
  tokens: Record<string, string>,
  format: ExportFormat,
): string {
  const trimmed = pattern.trim() || "{recipient_name}";
  const interpolated = trimmed.replace(
    /\{\{?\s*([^{}]+?)\s*\}?\}/g,
    (_m, rawKey: string) => {
      const key = rawKey.trim();
      return tokens[key] ?? "";
    },
  );
  const withoutExt = interpolated.replace(/\.(png|jpe?g|pdf)$/i, "");
  const sanitized = withoutExt
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._]+|[._]+$/g, "");
  return `${sanitized || "item_1"}.${format}`;
}

/**
 * Bulk ZIP export dialog consuming the shared in-memory `DatasetProvider`,
 * per-placeholder entry fields, row subset selection, filename-pattern preview,
 * canonical CSV submission, and async export-job polling (T036 & T037).
 */
export function ExportModal({
  open,
  onClose,
  designId,
  designTitle,
  onJobStarted,
}: ExportModalProps) {
  const { state, validation } = useDataset();
  const fieldKeys = state.orderedFieldKeys;

  const [excludedRowIndices, setExcludedRowIndices] = useState<Set<number>>(
    () => new Set(),
  );
  const [format, setFormat] = useState<ExportFormat>("png");
  const [filenamePattern, setFilenamePattern] = useState(() =>
    fieldKeys[0]
      ? `{${fieldKeys[0]}}_certificate`
      : `${designTitle.replace(/[^a-z0-9-_]+/gi, "_") || "design"}`,
  );

  // Submission & polling state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [serverIssues, setServerIssues] = useState<DatasetValidationIssue[]>(
    [],
  );
  const [activeJob, setActiveJob] = useState<ActiveExportJob | null>(null);
  const [dismissedCompletedJobId, setDismissedCompletedJobId] = useState<
    string | null
  >(null);
  const completionDownloadRef = useRef<HTMLAnchorElement | null>(null);
  const completionDismissRef = useRef<HTMLButtonElement | null>(null);

  // Build preview table headers and rows from canonical shared state
  const canonicalPreview = useMemo<{
    headers: string[];
    rows: Array<{ rowIndex: number; cells: string[]; tokens: Record<string, string> }>;
  }>(() => {
    if (fieldKeys.length === 0) {
      if (!state.fallbackGrid) {
        return { headers: [], rows: [] };
      }
      const { headers, rows } = state.fallbackGrid;
      return {
        headers,
        rows: rows.map((cells, rowIndex) => {
          const tokens: Record<string, string> = {};
          headers.forEach((h, idx) => {
            tokens[h] = cells[idx] ?? "";
          });
          return { rowIndex, cells, tokens };
        }),
      };
    }

    const hasStructuralError = validation.errors.some(
      (err) =>
        err.code === "UNEQUAL_ROW_COUNTS" ||
        err.code === "MISSING_FIELD_VALUES" ||
        err.code === "COLUMN_PARSE_ERROR",
    );
    if (hasStructuralError || validation.rowCount <= 0) {
      return { headers: fieldKeys, rows: [] };
    }

    const rows: Array<{
      rowIndex: number;
      cells: string[];
      tokens: Record<string, string>;
    }> = [];
    for (let rowIndex = 0; rowIndex < validation.rowCount; rowIndex += 1) {
      const cells: string[] = [];
      const tokens: Record<string, string> = {};
      for (const key of fieldKeys) {
        const val = state.fields[key]?.[rowIndex] ?? "";
        cells.push(val);
        tokens[key] = val;
      }
      rows.push({ rowIndex, cells, tokens });
    }
    return { headers: fieldKeys, rows };
  }, [fieldKeys, state.fallbackGrid, state.fields, validation.errors, validation.rowCount]);

  const totalRowCount = canonicalPreview.rows.length;

  const selectedRowIndices = useMemo<number[]>(() => {
    if (totalRowCount === 0) return [];
    const indices: number[] = [];
    for (let idx = 0; idx < totalRowCount; idx += 1) {
      if (!excludedRowIndices.has(idx)) {
        indices.push(idx);
      }
    }
    return indices;
  }, [excludedRowIndices, totalRowCount]);

  const exportValidation = useMemo(
    () => validateDatasetState(state, selectedRowIndices),
    [state, selectedRowIndices],
  );

  const sampleFilename = useMemo(() => {
    if (selectedRowIndices.length === 0) {
      return previewOutputFilename(filenamePattern, {}, format);
    }
    const firstRow = canonicalPreview.rows[selectedRowIndices[0]];
    return previewOutputFilename(
      filenamePattern,
      firstRow?.tokens ?? {},
      format,
    );
  }, [canonicalPreview.rows, filenamePattern, format, selectedRowIndices]);

  const activeJobId = activeJob?.id ?? null;
  const activeJobStatus = activeJob?.status ?? null;
  const isExportInProgress =
    activeJobStatus === "pending" || activeJobStatus === "processing";
  const showCompletionPopup = Boolean(
    activeJob &&
      activeJob.status === "completed" &&
      dismissedCompletedJobId !== activeJob.id,
  );

  // Poll job status while pending/processing
  useEffect(() => {
    if (
      !open ||
      !activeJobId ||
      (activeJobStatus !== "pending" && activeJobStatus !== "processing")
    ) {
      return;
    }

    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch(`/api/exports/${activeJobId}`, {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          id: string;
          format?: ExportFormat;
          status: ExportJobStatus;
          processed_count: number;
          total_count: number;
          error_message: string | null;
          download_url: string | null;
          download_urls?: string[] | null;
          expires_at: string | null;
        };
        if (cancelled) return;
        const downloadUrls =
          data.download_urls && data.download_urls.length > 0
            ? data.download_urls
            : data.download_url
              ? [data.download_url]
              : [];
        setActiveJob((prev) => ({
          id: data.id,
          format: data.format ?? prev?.format ?? "png",
          status: data.status,
          processedCount: data.processed_count,
          totalCount: data.total_count,
          errorMessage: data.error_message,
          downloadUrl: downloadUrls[0] ?? null,
          downloadUrls,
          expiresAt: data.expires_at,
        }));
      } catch {
        // Keep polling on transient network errors
      }
    };

    const timer = setInterval(() => {
      void poll();
    }, 1000);
    void poll();

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeJobId, activeJobStatus, open]);

  // Focus primary action and intercept Escape to dismiss only the completion popup
  useEffect(() => {
    if (!showCompletionPopup) return;

    const focusTarget =
      completionDownloadRef.current ?? completionDismissRef.current;
    focusTarget?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setDismissedCompletedJobId(activeJobId);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [activeJobId, showCompletionPopup]);

  function dismissCompletionPopup() {
    if (activeJob) {
      setDismissedCompletedJobId(activeJob.id);
    }
  }

  function handleClose() {
    if (activeJob?.status === "completed") {
      setDismissedCompletedJobId(activeJob.id);
    }
    onClose();
  }

  function resetRowExclusions() {
    setExcludedRowIndices(new Set());
    setSubmitError(null);
    setServerIssues([]);
  }

  function toggleRowSelection(rowIndex: number) {
    setExcludedRowIndices((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) {
        next.delete(rowIndex);
      } else {
        next.add(rowIndex);
      }
      return next;
    });
  }

  function selectAllRows() {
    setExcludedRowIndices(new Set());
  }

  function clearAllRows() {
    setExcludedRowIndices(
      new Set(canonicalPreview.rows.map((row) => row.rowIndex)),
    );
  }

  async function handleStartBulkExport() {
    const check = validateDatasetState(state, selectedRowIndices);
    if (!check.valid || selectedRowIndices.length === 0) return;

    const canonical = serializeDatasetToCanonicalCsv(state);
    if (!canonical) return;

    setSubmitting(true);
    setSubmitError(null);
    setServerIssues([]);
    setActiveJob(null);
    setDismissedCompletedJobId(null);

    try {
      const formData = new FormData();
      formData.append("format", format);
      formData.append("filename_pattern", filenamePattern.trim());
      formData.append("pasted_text", canonical.csvText);
      formData.append("delimiter", "comma");
      formData.append("has_header_row", "true");
      formData.append("column_mapping", JSON.stringify(canonical.columnMapping));

      const isSubset = selectedRowIndices.length < canonical.rowCount;
      if (isSubset) {
        formData.append("row_indices", JSON.stringify(selectedRowIndices));
      }

      const response = await fetch(`/api/designs/${designId}/exports`, {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        job_id?: string;
        status?: ExportJobStatus;
        total_count?: number;
        expires_at?: string;
        error?: string;
        issues?: DatasetValidationIssue[];
      };

      if (!response.ok || !payload.job_id) {
        setSubmitError(payload.error ?? "Failed to start bulk export.");
        setServerIssues(payload.issues ?? []);
        return;
      }

      const startedJob: ActiveExportJob = {
        id: payload.job_id,
        format,
        status: payload.status ?? "pending",
        processedCount: 0,
        totalCount: payload.total_count ?? selectedRowIndices.length,
        errorMessage: null,
        downloadUrl: null,
        downloadUrls: [],
        expiresAt: payload.expires_at ?? null,
      };
      setActiveJob(startedJob);
      onJobStarted?.({
        jobId: startedJob.id,
        totalCount: startedJob.totalCount,
      });
    } catch {
      setSubmitError("Network error while starting bulk export.");
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit =
    exportValidation.valid &&
    selectedRowIndices.length > 0 &&
    !submitting &&
    !isExportInProgress;

  const progressPercent =
    activeJob && activeJob.totalCount > 0
      ? Math.min(
          100,
          Math.round((activeJob.processedCount / activeJob.totalCount) * 100),
        )
      : 0;

  const completionExpiryLabel = formatArchiveExpiry(
    activeJob?.expiresAt ?? null,
  );
  const activeJobArchiveCount = activeJob?.downloadUrls.length ?? 0;
  const hasMultipleArchives = activeJobArchiveCount > 1;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleClose();
      }}
    >
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="border-b-2 border-border bg-background/60 px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <FolderArchiveIcon className="size-4 shrink-0" aria-hidden="true" />
            <span>Bulk Export ZIP — {designTitle}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Recipient data is held ephemerally in client memory, distributed per
            placeholder field, and discarded after the ZIP archive is built
            (zero database storage). Large exports are split automatically into
            multiple ZIP archives under 2 GB.
          </DialogDescription>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* 1. CSV / TXT File Upload */}
          <DatasetFileUploadControls
            idPrefix="export-modal-upload"
            onAfterUploadOrClear={resetRowExclusions}
          />

          {/* 2. Per-Placeholder Entry Areas (shared with editor Data panel) */}
          <PlaceholderDataFields
            idPrefix="export-modal"
            columns={2}
            onAfterClear={resetRowExclusions}
          />

          {/* 3. Row Subset Selection Table */}
          {canonicalPreview.rows.length > 0 ? (
            <div className="space-y-2.5 rounded-base border-2 border-border bg-background/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="font-heading text-xs uppercase tracking-wider text-foreground">
                    Rows to Export
                  </h3>
                  <Badge
                    variant={
                      selectedRowIndices.length > 0 ? "success" : "warning"
                    }
                  >
                    {formatDisplayRowCount(selectedRowIndices.length)} of{" "}
                    {formatDisplayRowCount(canonicalPreview.rows.length)}{" "}
                    selected
                  </Badge>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="neutral"
                    size="xs"
                    onClick={selectAllRows}
                  >
                    Select all
                  </Button>
                  <Button
                    type="button"
                    variant="neutral"
                    size="xs"
                    onClick={clearAllRows}
                  >
                    Clear selection
                  </Button>
                </div>
              </div>

              {selectedRowIndices.length === 0 ? (
                <p
                  role="alert"
                  className="text-xs font-medium text-destructive"
                >
                  Select at least one row to export.
                </p>
              ) : null}

              <div className="max-h-48 overflow-auto rounded-base border-2 border-border bg-secondary-background">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b-2 border-border bg-background text-foreground">
                    <tr>
                      <th className="w-10 px-2.5 py-2 font-heading">#</th>
                      {canonicalPreview.headers.map((header, colIdx) => (
                        <th
                          key={`${header}-${colIdx}`}
                          className="px-2.5 py-2 font-mono font-heading"
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {canonicalPreview.rows.slice(0, 100).map((row) => {
                      const isSelected = !excludedRowIndices.has(row.rowIndex);
                      return (
                        <tr
                          key={row.rowIndex}
                          className={
                            isSelected
                              ? "bg-secondary-background"
                              : "bg-background/40 opacity-60"
                          }
                        >
                          <td className="px-2.5 py-1.5">
                            <Checkbox
                              aria-label={`Select row ${row.rowIndex + 1}`}
                              checked={isSelected}
                              onCheckedChange={() =>
                                toggleRowSelection(row.rowIndex)
                              }
                            />
                          </td>
                          {row.cells.map((cell, colIdx) => (
                            <td
                              key={`${row.rowIndex}-${colIdx}`}
                              className="max-w-[200px] truncate px-2.5 py-1.5 font-mono"
                              title={cell}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {canonicalPreview.rows.length > 100 ? (
                <p className="text-[11px] text-foreground/75">
                  Showing first 100 rows in preview. All{" "}
                  {formatDisplayRowCount(selectedRowIndices.length)} selected
                  rows will be included in the ZIP export.
                </p>
              ) : null}
            </div>
          ) : null}

          {/* 4. Output Format & Filename Pattern */}
          <div className="grid grid-cols-1 gap-3 rounded-base border-2 border-border bg-background/40 p-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bulk-export-format" className="text-xs">
                Output File Format (packaged as ZIP)
              </Label>
              <Select
                value={format}
                onValueChange={(val) => {
                  if (val) setFormat(val as ExportFormat);
                }}
              >
                <SelectTrigger
                  id="bulk-export-format"
                  size="sm"
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="png">PNG (intrinsic canvas px)</SelectItem>
                  <SelectItem value="jpeg">
                    JPEG (intrinsic canvas px)
                  </SelectItem>
                  <SelectItem value="pdf">
                    PDF (single-page 96 DPI per item)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-filename-pattern" className="text-xs">
                Filename Pattern
              </Label>
              <Input
                id="bulk-filename-pattern"
                type="text"
                value={filenamePattern}
                onChange={(e) => setFilenamePattern(e.target.value)}
                placeholder="{recipient_name}_certificate"
                className="h-8 font-mono text-xs"
              />
              <p className="truncate text-[11px] text-foreground/75">
                Sample file:{" "}
                <span className="font-mono font-heading text-foreground">
                  {sampleFilename}
                </span>
              </p>
            </div>
          </div>

          {/* Server Submission Errors */}
          {submitError ? (
            <div
              role="alert"
              className="space-y-1 rounded-base border-2 border-destructive bg-destructive/15 px-3 py-2.5 text-xs text-foreground"
            >
              <p className="font-heading text-destructive">{submitError}</p>
              {serverIssues.length > 0 ? (
                <ul className="list-disc pl-4">
                  {serverIssues.map((issue, idx) => (
                    <li key={idx}>{issue.message}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {/* Active Export Job Status & Download */}
          {activeJob ? (
            <div className="space-y-2.5 rounded-base border-2 border-border bg-background/70 p-3.5 shadow-shadow">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-heading">Export Job</span>
                  <Badge
                    variant={
                      activeJob.status === "completed"
                        ? "success"
                        : activeJob.status === "failed"
                          ? "destructive"
                          : "default"
                    }
                  >
                    {activeJob.status.toUpperCase()}
                  </Badge>
                </div>
                <span className="font-mono text-foreground/80">
                  {activeJob.processedCount} / {activeJob.totalCount} rows
                </span>
              </div>

              <div className="h-3 w-full overflow-hidden rounded-base border-2 border-border bg-secondary-background">
                <div
                  className={
                    activeJob.status === "failed"
                      ? "h-full bg-destructive transition-all"
                      : "h-full bg-chart-4 transition-all"
                  }
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              {activeJob.status === "completed" &&
              activeJob.downloadUrls.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-xs font-heading text-foreground">
                    {activeJob.downloadUrls.length > 1
                      ? `${activeJob.downloadUrls.length} ZIP archives are ready for download.`
                      : "ZIP archive is ready for download."}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {activeJob.downloadUrls.map((url, index) => (
                      <a
                        key={url}
                        href={url}
                        download
                        className="inline-flex h-8 items-center gap-1.5 rounded-base border-2 border-border bg-main px-3 font-heading text-xs text-main-foreground shadow-shadow transition-all hover:translate-x-boxShadowX hover:translate-y-boxShadowY hover:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <DownloadIcon className="size-3.5" aria-hidden="true" />
                        <span>
                          {activeJob.downloadUrls.length > 1
                            ? `Download ZIP ${index + 1}/${activeJob.downloadUrls.length}`
                            : "Download ZIP"}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              ) : null}

              {activeJob.status === "failed" ? (
                <p className="text-xs font-medium text-destructive">
                  {activeJob.errorMessage ?? "Bulk export failed."}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Footer Actions */}
        <DialogFooter className="items-center justify-between border-t-2 border-border bg-background/60 px-5 py-3.5 sm:justify-between">
          <span className="text-xs text-foreground/80">
            {isExportInProgress && activeJob
              ? `Building ZIP archive… (${activeJob.processedCount} / ${activeJob.totalCount} rows)`
              : canSubmit
                ? `Ready to package ${formatDisplayRowCount(selectedRowIndices.length)} ${selectedRowIndices.length === 1 ? "file" : "files"} into ZIP (split automatically if over 2 GB)`
                : "Provide valid data across all placeholder fields to export"}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="neutral"
              size="sm"
              onClick={handleClose}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => void handleStartBulkExport()}
              disabled={!canSubmit}
            >
              {submitting ? (
                <>
                  <LoaderCircleIcon
                    className="animate-spin"
                    aria-hidden="true"
                  />
                  <span>Starting Export…</span>
                </>
              ) : isExportInProgress && activeJob ? (
                <>
                  <LoaderCircleIcon
                    className="animate-spin"
                    aria-hidden="true"
                  />
                  <span>
                    Building ZIP ({activeJob.processedCount}/
                    {activeJob.totalCount})…
                  </span>
                </>
              ) : (
                `Export ${selectedRowIndices.length > 0 ? formatDisplayRowCount(selectedRowIndices.length) : ""} as ZIP`
              )}
            </Button>
          </div>
        </DialogFooter>

        {/* Completion Notification Popup (scoped strictly to the Bulk Export ZIP window) */}
        {showCompletionPopup && activeJob ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-export-complete-title"
            aria-describedby="bulk-export-complete-description"
            onClick={dismissCompletionPopup}
            className="absolute inset-0 z-30 flex items-center justify-center bg-overlay/55 p-4 backdrop-blur-[1.5px] animate-in fade-in-0 duration-150 sm:p-6"
          >
            <div
              onClick={(event) => event.stopPropagation()}
              className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-base border-2 border-border bg-secondary-background text-foreground shadow-shadow animate-in fade-in-0 zoom-in-95 duration-150"
            >
              {/* Popup Header */}
              <div className="flex items-center justify-between gap-3 border-b-2 border-border bg-chart-4 px-5 py-3.5 text-black">
                <div className="flex items-center gap-2">
                  <CircleCheckIcon
                    className="size-5 shrink-0"
                    aria-hidden="true"
                  />
                  <h3
                    id="bulk-export-complete-title"
                    className="font-heading text-base leading-tight tracking-tight"
                  >
                    ZIP {hasMultipleArchives ? "Archives" : "Archive"} Created
                  </h3>
                </div>
                <Button
                  type="button"
                  variant="neutral"
                  size="icon-xs"
                  onClick={dismissCompletionPopup}
                  aria-label="Dismiss notification"
                >
                  <XIcon />
                </Button>
              </div>

              {/* Popup Body */}
              <div className="space-y-4 overflow-y-auto px-5 py-4">
                <p
                  id="bulk-export-complete-description"
                  className="text-xs leading-relaxed text-foreground/85"
                >
                  Your bulk ZIP{" "}
                  {hasMultipleArchives ? "archives" : "archive"} for{" "}
                  <span className="font-heading text-foreground">
                    {designTitle}
                  </span>{" "}
                  {hasMultipleArchives ? "have" : "has"} been created and{" "}
                  {hasMultipleArchives ? "are" : "is"} ready to download.
                </p>

                <div className="space-y-2.5 rounded-base border-2 border-border bg-background/60 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-foreground/75">Status</span>
                    <Badge variant="success">Completed</Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-foreground/75">Packaged Files</span>
                    <span className="font-mono font-heading text-foreground">
                      {activeJob.processedCount} / {activeJob.totalCount}{" "}
                      {activeJob.totalCount === 1 ? "file" : "files"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-foreground/75">Archive Format</span>
                    <Badge variant="neutral" className="font-mono uppercase">
                      {activeJob.format} · ZIP
                    </Badge>
                  </div>
                  {hasMultipleArchives ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-foreground/75">Archive Parts</span>
                      <span className="font-mono font-heading text-foreground">
                        {activeJobArchiveCount} ZIPs
                      </span>
                    </div>
                  ) : null}
                  {completionExpiryLabel ? (
                    <div className="flex items-center justify-between gap-2 border-t border-border/30 pt-2">
                      <span className="text-foreground/75">Available Until</span>
                      <span className="font-mono text-[11px] text-foreground/85">
                        {completionExpiryLabel}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Popup Footer */}
              <div className="flex flex-wrap items-center justify-end gap-2 border-t-2 border-border bg-background/60 px-5 py-3.5">
                <Button
                  ref={completionDismissRef}
                  type="button"
                  variant="neutral"
                  size="sm"
                  onClick={dismissCompletionPopup}
                >
                  Back to Export
                </Button>
                {activeJob.downloadUrls.map((url, index) => (
                  <a
                    key={url}
                    ref={index === 0 ? completionDownloadRef : undefined}
                    href={url}
                    download
                    className={cn(
                      buttonVariants({ variant: "default", size: "sm" }),
                    )}
                  >
                    <DownloadIcon aria-hidden="true" />
                    <span>
                      {activeJob.downloadUrls.length > 1
                        ? `Download ZIP ${index + 1}/${activeJob.downloadUrls.length}`
                        : "Download ZIP"}
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
