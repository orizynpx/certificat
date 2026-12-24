"use client";

import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import type { ExportFormat, ExportJobStatus } from "@/db/schema";
import {
  DatasetParseError,
  formatDelimiterLabel,
  parseDatasetText,
  type DelimiterOption,
  type ParsedDataset,
} from "@/lib/datasets/parser";
import {
  suggestColumnMapping,
  validateDataset,
  type DatasetValidationIssue,
} from "@/lib/datasets/validator";

export interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  designId: string;
  designTitle: string;
  placeholderKeys: string[];
  onJobStarted?: (job: { jobId: string; totalCount: number }) => void;
}

type DatasetInputMode = "upload" | "paste";

interface ActiveExportJob {
  id: string;
  status: ExportJobStatus;
  processedCount: number;
  totalCount: number;
  errorMessage: string | null;
  downloadUrl: string | null;
  expiresAt: string | null;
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

export function ExportModal({
  open,
  onClose,
  designId,
  designTitle,
  placeholderKeys,
  onJobStarted,
}: ExportModalProps) {
  const uniquePlaceholders = useMemo(
    () =>
      Array.from(
        new Set(
          placeholderKeys
            .map((k) => k.trim())
            .filter((k) => k.length > 0),
        ),
      ),
    [placeholderKeys],
  );

  const [inputMode, setInputMode] = useState<DatasetInputMode>("upload");

  // File upload state (ephemeral client-side read for preview + uploaded in multipart form)
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedFileText, setUploadedFileText] = useState("");
  const [uploadedFileSource, setUploadedFileSource] = useState<"csv" | "txt">(
    "csv",
  );
  const [fileReadError, setFileReadError] = useState<string | null>(null);

  // Pasted text state
  const [pastedText, setPastedText] = useState("");

  // Parser options
  const [delimiter, setDelimiter] = useState<DelimiterOption>("auto");
  const [hasHeaderRowOverride, setHasHeaderRowOverride] = useState<
    boolean | null
  >(null);

  // Mapping, row subset, and export options
  const [manualMapping, setManualMapping] = useState<Record<string, string>>(
    {},
  );
  const [excludedRowIndices, setExcludedRowIndices] = useState<Set<number>>(
    () => new Set(),
  );
  const [format, setFormat] = useState<ExportFormat>("png");
  const [filenamePattern, setFilenamePattern] = useState(() =>
    uniquePlaceholders[0]
      ? `{${uniquePlaceholders[0]}}_certificate`
      : `${designTitle.replace(/[^a-z0-9-_]+/gi, "_") || "design"}`,
  );

  // Submission & polling state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [serverIssues, setServerIssues] = useState<DatasetValidationIssue[]>(
    [],
  );
  const [activeJob, setActiveJob] = useState<ActiveExportJob | null>(null);

  const effectiveSource =
    inputMode === "upload" ? uploadedFileSource : "paste";
  const activeRawText =
    inputMode === "upload" ? uploadedFileText : pastedText;
  const effectiveHasHeaderRow =
    hasHeaderRowOverride !== null
      ? hasHeaderRowOverride
      : inputMode === "upload";

  // Parse dataset in-memory live as user uploads/pastes/adjusts delimiter
  const parseState = useMemo<{
    dataset: ParsedDataset | null;
    parseError: string | null;
  }>(() => {
    if (activeRawText.trim().length === 0) {
      return { dataset: null, parseError: null };
    }
    try {
      const dataset = parseDatasetText(activeRawText, {
        source: effectiveSource,
        delimiter,
        hasHeaderRow: effectiveHasHeaderRow,
      });
      return { dataset, parseError: null };
    } catch (err) {
      return {
        dataset: null,
        parseError:
          err instanceof DatasetParseError
            ? err.message
            : "Could not parse dataset input.",
      };
    }
  }, [activeRawText, delimiter, effectiveHasHeaderRow, effectiveSource]);

  const parsedDataset = parseState.dataset;

  // Merge suggested column mapping with explicit user selections
  const effectiveMapping = useMemo<Record<string, string>>(() => {
    if (!parsedDataset) return {};
    const suggested = suggestColumnMapping(
      uniquePlaceholders,
      parsedDataset.headers,
    );
    const validHeaderSet = new Set(parsedDataset.headers.filter(Boolean));
    const merged: Record<string, string> = {};

    for (const key of uniquePlaceholders) {
      const manual = manualMapping[key];
      if (manual !== undefined && (manual === "" || validHeaderSet.has(manual))) {
        merged[key] = manual;
      } else {
        merged[key] = suggested[key] ?? "";
      }
    }
    return merged;
  }, [manualMapping, parsedDataset, uniquePlaceholders]);

  const selectedRowIndices = useMemo<number[]>(() => {
    if (!parsedDataset) return [];
    const indices: number[] = [];
    for (const row of parsedDataset.rows) {
      if (!excludedRowIndices.has(row.rowIndex)) {
        indices.push(row.rowIndex);
      }
    }
    return indices;
  }, [excludedRowIndices, parsedDataset]);

  const validation = useMemo(() => {
    if (!parsedDataset) return null;
    return validateDataset(parsedDataset, {
      placeholderKeys: uniquePlaceholders,
      columnMapping: effectiveMapping,
      selectedRowIndices,
    });
  }, [effectiveMapping, parsedDataset, selectedRowIndices, uniquePlaceholders]);

  const sampleFilename = useMemo(() => {
    if (!parsedDataset || selectedRowIndices.length === 0) {
      return previewOutputFilename(filenamePattern, {}, format);
    }
    const firstRow = parsedDataset.rows[selectedRowIndices[0]];
    if (!firstRow) {
      return previewOutputFilename(filenamePattern, {}, format);
    }
    const tokens: Record<string, string> = { ...firstRow.values };
    for (const key of uniquePlaceholders) {
      const header = effectiveMapping[key];
      if (header) {
        tokens[key] = firstRow.values[header] ?? "";
      }
    }
    return previewOutputFilename(filenamePattern, tokens, format);
  }, [
    effectiveMapping,
    filenamePattern,
    format,
    parsedDataset,
    selectedRowIndices,
    uniquePlaceholders,
  ]);

  // Poll job status while pending/processing
  useEffect(() => {
    if (
      !open ||
      !activeJob ||
      (activeJob.status !== "pending" && activeJob.status !== "processing")
    ) {
      return;
    }

    let cancelled = false;
    const jobId = activeJob.id;

    const poll = async () => {
      try {
        const res = await fetch(`/api/exports/${jobId}`, {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          id: string;
          status: ExportJobStatus;
          processed_count: number;
          total_count: number;
          error_message: string | null;
          download_url: string | null;
          expires_at: string | null;
        };
        if (cancelled) return;
        setActiveJob({
          id: data.id,
          status: data.status,
          processedCount: data.processed_count,
          totalCount: data.total_count,
          errorMessage: data.error_message,
          downloadUrl: data.download_url,
          expiresAt: data.expires_at,
        });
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
  }, [activeJob, open]);

  if (!open) return null;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setFileReadError(null);
    setSubmitError(null);
    setServerIssues([]);
    setActiveJob(null);

    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setUploadedFile(null);
      setUploadedFileText("");
      return;
    }

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".csv") && !lowerName.endsWith(".txt")) {
      setUploadedFile(null);
      setUploadedFileText("");
      setFileReadError(
        "Unsupported file type. Upload a .csv or delimited .txt file.",
      );
      return;
    }

    if (file.size === 0) {
      setUploadedFile(null);
      setUploadedFileText("");
      setFileReadError("The selected file is empty.");
      return;
    }

    try {
      const text = await file.text();
      setUploadedFile(file);
      setUploadedFileSource(lowerName.endsWith(".csv") ? "csv" : "txt");
      setUploadedFileText(text);
      setHasHeaderRowOverride(true);
      setManualMapping({});
      setExcludedRowIndices(new Set());
    } catch {
      setFileReadError("Could not read the selected file.");
    }
  }

  function handleModeSwitch(nextMode: DatasetInputMode) {
    setInputMode(nextMode);
    setHasHeaderRowOverride(null);
    setManualMapping({});
    setExcludedRowIndices(new Set());
    setSubmitError(null);
    setServerIssues([]);
    setActiveJob(null);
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
    if (!parsedDataset) return;
    setExcludedRowIndices(
      new Set(parsedDataset.rows.map((row) => row.rowIndex)),
    );
  }

  async function handleStartBulkExport() {
    if (!parsedDataset || !validation?.valid) return;

    setSubmitting(true);
    setSubmitError(null);
    setServerIssues([]);
    setActiveJob(null);

    try {
      const formData = new FormData();
      formData.append("format", format);
      formData.append("filename_pattern", filenamePattern.trim());
      formData.append("delimiter", delimiter);
      formData.append("has_header_row", String(effectiveHasHeaderRow));
      formData.append("column_mapping", JSON.stringify(effectiveMapping));

      const isSubset = selectedRowIndices.length < parsedDataset.rows.length;
      if (isSubset) {
        formData.append("row_indices", JSON.stringify(selectedRowIndices));
      }

      if (inputMode === "upload" && uploadedFile) {
        formData.append("dataset_file", uploadedFile);
      } else {
        formData.append("pasted_text", pastedText);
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
        status: payload.status ?? "pending",
        processedCount: 0,
        totalCount: payload.total_count ?? selectedRowIndices.length,
        errorMessage: null,
        downloadUrl: null,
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
    Boolean(parsedDataset) &&
    !parseState.parseError &&
    !fileReadError &&
    Boolean(validation?.valid) &&
    selectedRowIndices.length > 0 &&
    !submitting;

  const progressPercent =
    activeJob && activeJob.totalCount > 0
      ? Math.min(
          100,
          Math.round((activeJob.processedCount / activeJob.totalCount) * 100),
        )
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-900">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <div>
            <h2
              id="bulk-export-modal-title"
              className="text-base font-semibold tracking-tight"
            >
              Bulk Export ZIP — {designTitle}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Recipient data is parsed ephemerally in-memory and discarded after
              the ZIP archive is created (zero database storage).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            Close
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* 1. Dataset Input Mode Switcher */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-md border border-neutral-300 p-0.5 dark:border-neutral-700">
                <button
                  type="button"
                  onClick={() => handleModeSwitch("upload")}
                  className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                    inputMode === "upload"
                      ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                      : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                  }`}
                >
                  Upload CSV / TXT
                </button>
                <button
                  type="button"
                  onClick={() => handleModeSwitch("paste")}
                  className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                    inputMode === "paste"
                      ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                      : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                  }`}
                >
                  Paste Text Lines
                </button>
              </div>

              {/* Delimiter & Header Controls */}
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                  <span>Delimiter</span>
                  <select
                    aria-label="Dataset delimiter"
                    value={delimiter}
                    onChange={(e) =>
                      setDelimiter(e.target.value as DelimiterOption)
                    }
                    className="rounded border border-neutral-300 bg-transparent px-2 py-1 text-xs text-neutral-900 dark:border-neutral-700 dark:text-neutral-100"
                  >
                    <option value="auto">Auto-detect</option>
                    <option value="comma">Comma (,)</option>
                    <option value="tab">Tab (\t)</option>
                    <option value="pipe">Pipe (|)</option>
                    <option value="none">Single column (none)</option>
                  </select>
                </label>

                <label className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                  <input
                    type="checkbox"
                    checked={effectiveHasHeaderRow}
                    onChange={(e) => {
                      setHasHeaderRowOverride(e.target.checked);
                      setManualMapping({});
                      setExcludedRowIndices(new Set());
                    }}
                  />
                  <span>First line is header</span>
                </label>
              </div>
            </div>

            {inputMode === "upload" ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="bulk-dataset-file"
                  className="block text-xs font-medium"
                >
                  Upload CSV or Delimited TXT File
                </label>
                <input
                  id="bulk-dataset-file"
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  onChange={(e) => void handleFileChange(e)}
                  className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-neutral-100 file:px-2.5 file:py-1 file:text-xs file:font-medium dark:border-neutral-700 dark:file:bg-neutral-800"
                />
                {uploadedFile ? (
                  <p className="text-xs text-neutral-500">
                    Loaded <span className="font-mono">{uploadedFile.name}</span>{" "}
                    ({uploadedFile.size.toLocaleString()} bytes)
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="bulk-dataset-paste"
                  className="block text-xs font-medium"
                >
                  Paste Recipient Data (one row per line; omit delimiters for a
                  single column, or separate columns with comma, tab, or pipe)
                </label>
                <textarea
                  id="bulk-dataset-paste"
                  rows={5}
                  value={pastedText}
                  onChange={(e) => {
                    setPastedText(e.target.value);
                    setManualMapping({});
                    setExcludedRowIndices(new Set());
                    setSubmitError(null);
                    setServerIssues([]);
                  }}
                  placeholder={
                    uniquePlaceholders.length <= 1
                      ? "Alice Morgan\nBen Carter\nClara Diaz"
                      : "Alice Morgan, Web Engineering\nBen Carter, Data Science\nClara Diaz, Product Design"
                  }
                  className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 font-mono text-xs outline-none focus:border-neutral-900 dark:border-neutral-700 dark:focus:border-neutral-100"
                />
              </div>
            )}

            {fileReadError || parseState.parseError ? (
              <p
                role="alert"
                className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300"
              >
                {fileReadError ?? parseState.parseError}
              </p>
            ) : null}
          </div>

          {/* 2. Parsed Summary & Validation Feedback */}
          {parsedDataset ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 px-3 py-2 text-xs text-neutral-600 dark:bg-neutral-800/60 dark:text-neutral-300">
                <span>
                  Delimiter:{" "}
                  <strong>{formatDelimiterLabel(parsedDataset.delimiter)}</strong>
                </span>
                <span>•</span>
                <span>
                  Columns: <strong>{parsedDataset.headers.length}</strong>
                </span>
                <span>•</span>
                <span>
                  Rows: <strong>{parsedDataset.rows.length}</strong>
                </span>
                {parsedDataset.ignoredEmptyLineNumbers.length > 0 ? (
                  <>
                    <span>•</span>
                    <span>
                      Ignored{" "}
                      <strong>
                        {parsedDataset.ignoredEmptyLineNumbers.length}
                      </strong>{" "}
                      blank line(s)
                    </span>
                  </>
                ) : null}
              </div>

              {validation && validation.errors.length > 0 ? (
                <div
                  role="alert"
                  className="space-y-1 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
                >
                  <p className="font-semibold">
                    Fix these validation issues before exporting:
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {validation.errors.map((issue, idx) => (
                      <li key={`${issue.code}-${idx}`}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {validation && validation.warnings.length > 0 ? (
                <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <p className="font-semibold">Notices:</p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {validation.warnings.map((issue, idx) => (
                      <li key={`${issue.code}-${idx}`}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* 3. Placeholder Column Mapping */}
              <div className="space-y-2 rounded-md border border-neutral-200 p-3.5 dark:border-neutral-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  Placeholder Column Mapping
                </h3>
                {uniquePlaceholders.length === 0 ? (
                  <p className="text-xs text-neutral-500">
                    This design has no dynamic placeholder fields. One file per
                    selected row will still be generated using your filename
                    pattern.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {uniquePlaceholders.map((fieldKey) => (
                      <div key={fieldKey} className="space-y-1">
                        <label
                          htmlFor={`map-${fieldKey}`}
                          className="block font-mono text-xs font-medium"
                        >
                          {`{${fieldKey}}`}
                        </label>
                        <select
                          id={`map-${fieldKey}`}
                          value={effectiveMapping[fieldKey] ?? ""}
                          onChange={(e) =>
                            setManualMapping((prev) => ({
                              ...prev,
                              [fieldKey]: e.target.value,
                            }))
                          }
                          className="w-full rounded border border-neutral-300 bg-transparent px-2.5 py-1.5 text-xs dark:border-neutral-700"
                        >
                          <option value="">-- Select column --</option>
                          {parsedDataset.headers
                            .filter((h) => h.length > 0)
                            .map((header) => (
                              <option key={header} value={header}>
                                {header}
                              </option>
                            ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 4. Row Subset Selection & Preview Table */}
              {parsedDataset.rows.length > 0 ? (
                <div className="space-y-2 rounded-md border border-neutral-200 p-3.5 dark:border-neutral-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                      Rows to Export ({selectedRowIndices.length} of{" "}
                      {parsedDataset.rows.length} selected)
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={selectAllRows}
                        className="text-xs font-medium text-neutral-700 hover:underline dark:text-neutral-300"
                      >
                        Select all
                      </button>
                      <span className="text-neutral-300 dark:text-neutral-700">
                        |
                      </span>
                      <button
                        type="button"
                        onClick={clearAllRows}
                        className="text-xs font-medium text-neutral-700 hover:underline dark:text-neutral-300"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="max-h-44 overflow-auto rounded border border-neutral-200 dark:border-neutral-800">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                        <tr>
                          <th className="w-8 px-2 py-1.5">#</th>
                          {parsedDataset.headers.map((header, colIdx) => (
                            <th
                              key={`${header}-${colIdx}`}
                              className="px-2 py-1.5 font-medium"
                            >
                              {header || `(Col ${colIdx + 1})`}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                        {parsedDataset.rows.slice(0, 100).map((row) => {
                          const isSelected = !excludedRowIndices.has(
                            row.rowIndex,
                          );
                          const isMismatched =
                            row.rawFields.length !==
                            parsedDataset.headers.length;
                          return (
                            <tr
                              key={row.rowIndex}
                              className={
                                isMismatched
                                  ? "bg-red-50/70 dark:bg-red-950/30"
                                  : undefined
                              }
                            >
                              <td className="px-2 py-1">
                                <input
                                  type="checkbox"
                                  aria-label={`Select row ${row.rowIndex + 1}`}
                                  checked={isSelected}
                                  onChange={() =>
                                    toggleRowSelection(row.rowIndex)
                                  }
                                />
                              </td>
                              {parsedDataset.headers.map((header, colIdx) => (
                                <td
                                  key={`${row.rowIndex}-${colIdx}`}
                                  className="max-w-[200px] truncate px-2 py-1 font-mono"
                                >
                                  {header
                                    ? (row.values[header] ?? "")
                                    : (row.rawFields[colIdx] ?? "")}
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {parsedDataset.rows.length > 100 ? (
                    <p className="text-[11px] text-neutral-500">
                      Showing first 100 rows in preview. All{" "}
                      {selectedRowIndices.length} selected rows will be included
                      in the ZIP export.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 5. Output Format & Filename Pattern */}
          <div className="grid grid-cols-1 gap-3 rounded-md border border-neutral-200 p-3.5 sm:grid-cols-2 dark:border-neutral-800">
            <div className="space-y-1">
              <label
                htmlFor="bulk-export-format"
                className="block text-xs font-medium"
              >
                Output File Format (packaged as ZIP)
              </label>
              <select
                id="bulk-export-format"
                value={format}
                onChange={(e) => setFormat(e.target.value as ExportFormat)}
                className="w-full rounded border border-neutral-300 bg-transparent px-2.5 py-1.5 text-xs dark:border-neutral-700"
              >
                <option value="png">PNG (intrinsic canvas px)</option>
                <option value="jpeg">JPEG (intrinsic canvas px)</option>
                <option value="pdf">PDF (single-page 96 DPI per item)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="bulk-filename-pattern"
                className="block text-xs font-medium"
              >
                Filename Pattern
              </label>
              <input
                id="bulk-filename-pattern"
                type="text"
                value={filenamePattern}
                onChange={(e) => setFilenamePattern(e.target.value)}
                placeholder="{recipient_name}_certificate"
                className="w-full rounded border border-neutral-300 bg-transparent px-2.5 py-1.5 font-mono text-xs dark:border-neutral-700"
              />
              <p className="truncate text-[11px] text-neutral-500">
                Sample file: <span className="font-mono">{sampleFilename}</span>
              </p>
            </div>
          </div>

          {/* Server Submission Errors */}
          {submitError ? (
            <div
              role="alert"
              className="space-y-1 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300"
            >
              <p className="font-medium">{submitError}</p>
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
            <div className="space-y-2.5 rounded-md border border-neutral-200 bg-neutral-50 p-3.5 dark:border-neutral-800 dark:bg-neutral-800/50">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold">
                  Export Job:{" "}
                  <span className="uppercase">{activeJob.status}</span>
                </span>
                <span className="font-mono text-neutral-600 dark:text-neutral-300">
                  {activeJob.processedCount} / {activeJob.totalCount} rows
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700">
                <div
                  className={`h-full transition-all ${
                    activeJob.status === "failed"
                      ? "bg-red-600"
                      : "bg-emerald-600"
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              {activeJob.status === "completed" && activeJob.downloadUrl ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-emerald-700 dark:text-emerald-300">
                    ZIP archive is ready for download.
                  </span>
                  <a
                    href={activeJob.downloadUrl}
                    download
                    className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                  >
                    Download ZIP
                  </a>
                </div>
              ) : null}

              {activeJob.status === "failed" ? (
                <p className="text-xs text-red-700 dark:text-red-300">
                  {activeJob.errorMessage ?? "Bulk export failed."}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-neutral-200 px-5 py-3.5 dark:border-neutral-800">
          <span className="text-xs text-neutral-500">
            {selectedRowIndices.length > 0
              ? `Ready to package ${selectedRowIndices.length} ${selectedRowIndices.length === 1 ? "file" : "files"} into 1 ZIP`
              : "Upload a CSV/TXT file or paste recipient lines to begin"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleStartBulkExport()}
              disabled={!canSubmit}
              className="rounded-md bg-neutral-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
            >
              {submitting
                ? "Starting Export..."
                : `Export ${selectedRowIndices.length || ""} as ZIP`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
