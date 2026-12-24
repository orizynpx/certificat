"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ExportFormat, ExportJobStatus } from "@/db/schema";

export interface TrackedExportJob {
  id: string;
  designId: string;
  format: ExportFormat;
  status: ExportJobStatus;
  processedCount: number;
  totalCount: number;
  filenamePattern?: string;
  errorMessage: string | null;
  downloadUrl: string | null;
  expiresAt: string;
  isExpired: boolean;
  createdAt?: string;
}

export interface ExportStatusModalProps {
  open: boolean;
  onClose: () => void;
  /** Optional specific export job ID to focus and poll immediately. */
  jobId?: string | null;
  /** Optional design ID used to list recent export jobs for that design. */
  designId?: string;
  /** Optional design title displayed in the dialog heading. */
  designTitle?: string;
  /** Polling cadence in milliseconds while jobs are pending/processing (default 1500ms). */
  pollIntervalMs?: number;
}

interface RawJobPayload {
  id: string;
  design_id: string;
  format: ExportFormat;
  status: ExportJobStatus;
  processed_count: number;
  total_count: number;
  filename_pattern?: string;
  error_message: string | null;
  download_url: string | null;
  expires_at: string;
  is_expired?: boolean;
  created_at?: string;
}

function normalizeJob(raw: RawJobPayload): TrackedExportJob {
  const expiresMs = new Date(raw.expires_at).getTime();
  const isExpired =
    raw.is_expired !== undefined
      ? raw.is_expired
      : Number.isFinite(expiresMs) && expiresMs <= Date.now();

  return {
    id: raw.id,
    designId: raw.design_id,
    format: raw.format,
    status: raw.status,
    processedCount: raw.processed_count,
    totalCount: raw.total_count,
    filenamePattern: raw.filename_pattern,
    errorMessage: raw.error_message,
    downloadUrl: isExpired ? null : raw.download_url,
    expiresAt: raw.expires_at,
    isExpired,
    createdAt: raw.created_at,
  };
}

function formatExpiryLabel(isoDate: string, isExpired: boolean): string {
  if (isExpired) {
    return "Expired — archive removed";
  }
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "Expiry unknown";
  }
  const remainingMs = date.getTime() - Date.now();
  if (remainingMs <= 0) {
    return "Expired — archive removed";
  }
  const remainingHours = Math.floor(remainingMs / (60 * 60 * 1000));
  const remainingMinutes = Math.floor(
    (remainingMs % (60 * 60 * 1000)) / (60 * 1000),
  );
  const formattedDate = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);

  if (remainingHours >= 1) {
    return `Expires in ${remainingHours}h ${remainingMinutes}m (${formattedDate})`;
  }
  return `Expires in ${Math.max(1, remainingMinutes)}m (${formattedDate})`;
}

function statusBadgeClasses(status: ExportJobStatus, isExpired: boolean): string {
  if (status === "completed" && isExpired) {
    return "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300";
  }
  switch (status) {
    case "pending":
      return "bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200";
    case "processing":
      return "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300";
    case "completed":
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
    case "failed":
      return "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300";
  }
}

function statusDisplayLabel(status: ExportJobStatus, isExpired: boolean): string {
  if (status === "completed" && isExpired) return "Expired";
  switch (status) {
    case "pending":
      return "Pending";
    case "processing":
      return "Processing";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
  }
}

/**
 * Real-time export job status polling and progress modal (T028, US6, FR-051–FR-054, SC-009).
 *
 * Displays live status transitions (`pending` -> `processing` -> `completed` / `failed`),
 * processed row counts, readable failure reasons, retention expiry countdown, and ZIP
 * downloads until expiration.
 */
export function ExportStatusModal({
  open,
  onClose,
  jobId,
  designId,
  designTitle,
  pollIntervalMs = 1500,
}: ExportStatusModalProps) {
  const [jobs, setJobs] = useState<TrackedExportJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(
    jobId ?? null,
  );
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const effectiveSelectedId = selectedJobId ?? jobId ?? jobs[0]?.id ?? null;

  const selectedJob = useMemo(
    () => jobs.find((item) => item.id === effectiveSelectedId) ?? jobs[0] ?? null,
    [effectiveSelectedId, jobs],
  );

  const hasRunningJobs = useMemo(
    () =>
      jobs.some(
        (item) => item.status === "pending" || item.status === "processing",
      ),
    [jobs],
  );

  const fetchJobs = useCallback(
    async (isBackgroundPoll: boolean) => {
      if (!isBackgroundPoll) {
        setLoading(true);
      }

      try {
        if (jobId && !designId) {
          const response = await fetch(`/api/exports/${jobId}`, {
            cache: "no-store",
          });
          if (!response.ok) {
            const errPayload = (await response.json().catch(() => ({}))) as {
              error?: string;
            };
            throw new Error(
              errPayload.error ?? "Failed to load export job status.",
            );
          }
          const data = (await response.json()) as RawJobPayload;
          const normalized = normalizeJob(data);
          setJobs([normalized]);
          setSelectedJobId(normalized.id);
          setFetchError(null);
          return;
        }

        const query = designId
          ? `?designId=${encodeURIComponent(designId)}`
          : "";
        const response = await fetch(`/api/exports${query}`, {
          cache: "no-store",
        });
        if (!response.ok) {
          const errPayload = (await response.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(errPayload.error ?? "Failed to load export jobs.");
        }

        const data = (await response.json()) as { jobs?: RawJobPayload[] };
        const normalizedList = (data.jobs ?? []).map(normalizeJob);

        // If a specific newly started jobId wasn't in the list yet, fetch it directly
        if (jobId && !normalizedList.some((item) => item.id === jobId)) {
          const singleRes = await fetch(`/api/exports/${jobId}`, {
            cache: "no-store",
          });
          if (singleRes.ok) {
            const singleData = (await singleRes.json()) as RawJobPayload;
            normalizedList.unshift(normalizeJob(singleData));
          }
        }

        setJobs(normalizedList);
        if (jobId) {
          setSelectedJobId(jobId);
        }
        setFetchError(null);
      } catch (err) {
        setFetchError(
          err instanceof Error
            ? err.message
            : "Could not retrieve export job status.",
        );
      } finally {
        if (!isBackgroundPoll) {
          setLoading(false);
        }
      }
    },
    [designId, jobId],
  );

  // Initial load when modal opens or target jobId/designId changes
  useEffect(() => {
    if (!open) return;
    let active = true;

    const load = async () => {
      if (!active) return;
      await fetchJobs(false);
    };
    void load();

    return () => {
      active = false;
    };
  }, [fetchJobs, open]);

  // Continuous polling while any tracked job is pending or processing
  useEffect(() => {
    if (!open || !hasRunningJobs) return;

    const timer = setInterval(() => {
      void fetchJobs(true);
    }, Math.max(500, pollIntervalMs));

    return () => clearInterval(timer);
  }, [fetchJobs, hasRunningJobs, open, pollIntervalMs]);

  if (!open) return null;

  const progressPercent =
    selectedJob && selectedJob.totalCount > 0
      ? Math.min(
          100,
          Math.round(
            (selectedJob.processedCount / selectedJob.totalCount) * 100,
          ),
        )
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-status-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
          <div>
            <h2
              id="export-status-modal-title"
              className="text-base font-semibold tracking-tight"
            >
              Export Jobs{designTitle ? ` — ${designTitle}` : ""}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Completed ZIP archives remain downloadable until their 24–72 hour
              retention window expires.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchJobs(false)}
              disabled={loading}
              className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              Close
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {fetchError ? (
            <p
              role="alert"
              className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300"
            >
              {fetchError}
            </p>
          ) : null}

          {loading && jobs.length === 0 ? (
            <div className="py-10 text-center text-xs text-neutral-500">
              Loading export jobs...
            </div>
          ) : jobs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-neutral-300 px-6 py-10 text-center dark:border-neutral-800">
              <p className="text-sm font-medium">No bulk export jobs yet</p>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Start a bulk export to track progress and download your ZIP
                archive here.
              </p>
            </div>
          ) : (
            <>
              {/* Active / Selected Job Detail Card */}
              {selectedJob ? (
                <section className="space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-800/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClasses(selectedJob.status, selectedJob.isExpired)}`}
                      >
                        {statusDisplayLabel(
                          selectedJob.status,
                          selectedJob.isExpired,
                        )}
                      </span>
                      <span className="rounded bg-neutral-200 px-1.5 py-0.5 font-mono text-[11px] uppercase text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200">
                        {selectedJob.format}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-neutral-600 dark:text-neutral-300">
                      {selectedJob.processedCount} / {selectedJob.totalCount}{" "}
                      rows ({progressPercent}%)
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div
                    role="progressbar"
                    aria-label="Export job progress"
                    aria-valuemin={0}
                    aria-valuemax={Math.max(1, selectedJob.totalCount)}
                    aria-valuenow={selectedJob.processedCount}
                    className="h-2.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700"
                  >
                    <div
                      className={`h-full transition-all duration-300 ${
                        selectedJob.status === "failed"
                          ? "bg-red-600"
                          : selectedJob.status === "completed" &&
                              selectedJob.isExpired
                            ? "bg-amber-500"
                            : "bg-emerald-600"
                      }`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>

                  {/* Readable Failure Reason (FR-052, SC-009) */}
                  {selectedJob.status === "failed" ? (
                    <div
                      role="alert"
                      className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
                    >
                      <span className="font-semibold">Failure reason: </span>
                      {selectedJob.errorMessage ||
                        "The export job failed before completing."}
                    </div>
                  ) : null}

                  {/* Download / Retention Status */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <span className="text-neutral-600 dark:text-neutral-400">
                      {selectedJob.status === "pending"
                        ? "Queued and waiting to start..."
                        : selectedJob.status === "processing"
                          ? "Rendering personalized files into ZIP archive..."
                          : formatExpiryLabel(
                              selectedJob.expiresAt,
                              selectedJob.isExpired,
                            )}
                    </span>

                    {selectedJob.status === "completed" &&
                    !selectedJob.isExpired &&
                    selectedJob.downloadUrl ? (
                      <a
                        href={selectedJob.downloadUrl}
                        download
                        className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                      >
                        Download ZIP
                      </a>
                    ) : null}
                  </div>
                </section>
              ) : null}

              {/* Recent Export Jobs History List */}
              {jobs.length > 1 ? (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                    Recent Export Jobs ({jobs.length})
                  </h3>
                  <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                    {jobs.map((job) => {
                      const isSelected = job.id === selectedJob?.id;
                      return (
                        <li
                          key={job.id}
                          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs ${
                            isSelected
                              ? "bg-neutral-100/80 dark:bg-neutral-800/60"
                              : ""
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedJobId(job.id)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span
                              className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${statusBadgeClasses(job.status, job.isExpired)}`}
                            >
                              {statusDisplayLabel(job.status, job.isExpired)}
                            </span>
                            <span className="font-mono text-neutral-700 dark:text-neutral-200">
                              {job.processedCount}/{job.totalCount} (
                              {job.format.toUpperCase()})
                            </span>
                            {job.errorMessage ? (
                              <span className="truncate text-red-600 dark:text-red-400">
                                — {job.errorMessage}
                              </span>
                            ) : null}
                          </button>

                          {job.status === "completed" &&
                          !job.isExpired &&
                          job.downloadUrl ? (
                            <a
                              href={job.downloadUrl}
                              download
                              className="shrink-0 font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                            >
                              Download
                            </a>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
