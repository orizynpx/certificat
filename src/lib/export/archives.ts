/**
 * Helpers for multi-part bulk export archives.
 *
 * Large datasets can produce ZIP archives larger than 2 GB, which are unsafe
 * for browsers/downloads. Bulk export workers therefore split output into
 * sequential ZIP parts under the size limit and record all part storage keys
 * on the export job (`archive_urls`). `archive_url` remains populated with the
 * first part for backwards compatibility.
 */

export interface ExportArchiveJobFields {
  archiveUrl?: string | null;
  archiveUrls?: string[] | null;
}

export function resolveExportArchiveUrls(
  job: ExportArchiveJobFields,
): string[] {
  if (Array.isArray(job.archiveUrls) && job.archiveUrls.length > 0) {
    return job.archiveUrls.filter(
      (url): url is string => typeof url === "string" && url.length > 0,
    );
  }
  return job.archiveUrl ? [job.archiveUrl] : [];
}

/**
 * Builds API download URLs for a job's archive parts. Single-part jobs use the
 * original `/api/exports/{jobId}/download` path; multi-part jobs append
 * `?part=N` (1-based).
 */
export function buildExportDownloadUrls(
  jobId: string,
  archiveUrls: readonly string[],
): string[] {
  if (archiveUrls.length === 0) return [];
  if (archiveUrls.length === 1) {
    return [`/api/exports/${jobId}/download`];
  }
  return archiveUrls.map(
    (_url, index) => `/api/exports/${jobId}/download?part=${index + 1}`,
  );
}

export function buildArchiveStorageFilename(
  jobId: string,
  partNumber: number,
): string {
  return partNumber === 1 ? `${jobId}.zip` : `${jobId}-part-${partNumber}.zip`;
}

export function buildArchiveDownloadFilename(
  jobId: string,
  partNumber: number,
  totalParts: number,
): string {
  return totalParts > 1
    ? `certificat-export-${jobId}-part-${partNumber}.zip`
    : `certificat-export-${jobId}.zip`;
}
