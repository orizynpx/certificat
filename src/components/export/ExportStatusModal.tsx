"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ExportFormat, ExportJobStatus } from "@/db/schema";
import { cn } from "@/lib/utils";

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
  downloadUrls: string[];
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
  download_urls?: string[] | null;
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
  const downloadUrls = isExpired
    ? []
    : raw.download_urls && raw.download_urls.length > 0
      ? raw.download_urls
      : raw.download_url
        ? [raw.download_url]
        : [];

  return {
    id: raw.id,
    designId: raw.design_id,
    format: raw.format,
    status: raw.status,
    processedCount: raw.processed_count,
    totalCount: raw.total_count,
    filenamePattern: raw.filename_pattern,
    errorMessage: raw.error_message,
    downloadUrl: downloadUrls[0] ?? null,
    downloadUrls,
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

function statusBadgeVariant(
  status: ExportJobStatus,
  isExpired: boolean,
): "default" | "neutral" | "success" | "warning" | "destructive" {
  if (status === "completed" && isExpired) {
    return "warning";
  }
  switch (status) {
    case "pending":
      return "neutral";
    case "processing":
      return "default";
    case "completed":
      return "success";
    case "failed":
      return "destructive";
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
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        {/* Header */}
        <DialogHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b-2 border-border bg-background/60 px-5 py-4">
          <div className="space-y-1">
            <DialogTitle>
              Export Jobs{designTitle ? ` — ${designTitle}` : ""}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Completed ZIP archives (split into under-2 GB parts when needed)
              remain downloadable until their 24–72 hour retention window
              expires.
            </DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="neutral"
              size="xs"
              onClick={() => void fetchJobs(false)}
              disabled={loading}
            >
              {loading ? "Refreshing..." : "Refresh"}
            </Button>
            <Button type="button" variant="neutral" size="xs" onClick={onClose}>
              Close
            </Button>
          </div>
        </DialogHeader>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {fetchError ? (
            <p
              role="alert"
              className="rounded-base border-2 border-border bg-destructive/15 px-3 py-2 text-xs font-heading text-destructive shadow-shadow"
            >
              {fetchError}
            </p>
          ) : null}

          {loading && jobs.length === 0 ? (
            <div className="py-10 text-center text-xs font-heading text-foreground/70">
              Loading export jobs...
            </div>
          ) : jobs.length === 0 ? (
            <Card className="border-dashed text-center">
              <CardContent className="py-6">
                <p className="text-sm font-heading">No bulk export jobs yet</p>
                <p className="mt-1 text-xs text-foreground/75">
                  Start a bulk export to track progress and download your ZIP
                  archive here.
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Active / Selected Job Detail Card */}
              {selectedJob ? (
                <Card size="sm" className="bg-background/50">
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={statusBadgeVariant(
                            selectedJob.status,
                            selectedJob.isExpired,
                          )}
                        >
                          {statusDisplayLabel(
                            selectedJob.status,
                            selectedJob.isExpired,
                          )}
                        </Badge>
                        <Badge variant="neutral" className="font-mono uppercase">
                          {selectedJob.format}
                        </Badge>
                      </div>
                      <span className="font-mono text-xs font-heading text-foreground">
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
                      className="h-3 w-full overflow-hidden rounded-base border-2 border-border bg-secondary-background"
                    >
                      <div
                        className={cn(
                          "h-full transition-all duration-300",
                          selectedJob.status === "failed"
                            ? "bg-destructive"
                            : selectedJob.status === "completed" &&
                                selectedJob.isExpired
                              ? "bg-chart-3"
                              : "bg-chart-4",
                        )}
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>

                    {/* Readable Failure Reason (FR-052, SC-009) */}
                    {selectedJob.status === "failed" ? (
                      <div
                        role="alert"
                        className="rounded-base border-2 border-border bg-destructive/15 px-3 py-2 text-xs text-foreground"
                      >
                        <span className="font-heading text-destructive">
                          Failure reason:{" "}
                        </span>
                        {selectedJob.errorMessage ||
                          "The export job failed before completing."}
                      </div>
                    ) : null}

                    {/* Download / Retention Status */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <span className="text-foreground/80">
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
                      selectedJob.downloadUrls.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {selectedJob.downloadUrls.map((url, index) => (
                            <a
                              key={url}
                              href={url}
                              download
                              className={cn(
                                buttonVariants({
                                  variant: "default",
                                  size: "xs",
                                }),
                              )}
                            >
                              {selectedJob.downloadUrls.length > 1
                                ? `Download ZIP ${index + 1}/${selectedJob.downloadUrls.length}`
                                : "Download ZIP"}
                            </a>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              {/* Recent Export Jobs History List */}
              {jobs.length > 1 ? (
                <div className="space-y-2">
                  <h3 className="text-xs font-heading uppercase tracking-wider text-foreground/70">
                    Recent Export Jobs ({jobs.length})
                  </h3>
                  <ul className="divide-y-2 divide-border overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-shadow">
                    {jobs.map((job) => {
                      const isSelected = job.id === selectedJob?.id;
                      return (
                        <li
                          key={job.id}
                          className={cn(
                            "flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs",
                            isSelected ? "bg-main/20" : "",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedJobId(job.id)}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-base text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          >
                            <Badge
                              variant={statusBadgeVariant(
                                job.status,
                                job.isExpired,
                              )}
                              className="shrink-0 text-[11px]"
                            >
                              {statusDisplayLabel(job.status, job.isExpired)}
                            </Badge>
                            <span className="font-mono font-heading text-foreground">
                              {job.processedCount}/{job.totalCount} (
                              {job.format.toUpperCase()})
                            </span>
                            {job.errorMessage ? (
                              <span className="truncate text-destructive">
                                — {job.errorMessage}
                              </span>
                            ) : null}
                          </button>

                          {job.status === "completed" &&
                          !job.isExpired &&
                          job.downloadUrls.length > 0 ? (
                            <div className="flex shrink-0 flex-wrap items-center gap-2">
                              {job.downloadUrls.map((url, index) => (
                                <a
                                  key={url}
                                  href={url}
                                  download
                                  className="rounded-base font-heading text-foreground underline underline-offset-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                >
                                  {job.downloadUrls.length > 1
                                    ? `Part ${index + 1}`
                                    : "Download"}
                                </a>
                              ))}
                            </div>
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
      </DialogContent>
    </Dialog>
  );
}
