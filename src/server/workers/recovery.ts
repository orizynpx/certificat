import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { exportJobs } from "@/db/schema";
import { resolveExportArchiveUrls } from "@/lib/export/archives";
import { getCategoryDir, resolveStorageKey } from "@/lib/storage";

/**
 * Startup recovery utility for bulk export jobs (T029, FR-059).
 *
 * When the server restarts while asynchronous export jobs are in the
 * `"processing"` state, their in-memory worker and ephemeral dataset rows
 * are gone. Running `recoverStuckExportJobs()` on startup marks all stuck
 * `"processing"` jobs as `"failed"` with a clear, readable error message
 * and removes any partial archive or `.tmp` files they left behind.
 */

export const STUCK_PROCESSING_JOB_ERROR =
  "Export was interrupted by a server restart before completion. Please start a new export.";

export interface RecoveryOptions {
  /** Readable error message persisted on recovered jobs. */
  errorMessage?: string;
  /** Timestamp override for deterministic testing. */
  now?: Date;
  /** Remove leftover `.tmp` files for recovered jobs inside `exports/`. Defaults to `true`. */
  removePartialTempFiles?: boolean;
}

export interface RecoveryResult {
  recoveredJobIds: string[];
  recoveredCount: number;
  removedFiles: string[];
  ranAt: string;
}

const globalForRecovery = globalThis as unknown as {
  __certificatStartupRecoveryPromise?: Promise<RecoveryResult>;
};

async function collectFilesRecursively(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return [];
    throw err;
  }

  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFilesRecursively(fullPath)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Removes leftover partial `.tmp` archive files under `exports/` matching
 * interrupted job IDs (or all `.zip.*.tmp` files when `jobIds` is omitted).
 * Exported as a pure filesystem helper for deterministic testing.
 */
export async function cleanupPartialTempFilesOnDisk(
  jobIds?: ReadonlySet<string>,
  exportsDir = getCategoryDir("exports"),
): Promise<string[]> {
  const allFiles = await collectFilesRecursively(exportsDir);
  const removed: string[] = [];

  for (const filePath of allFiles) {
    const base = path.basename(filePath);
    if (!base.endsWith(".tmp")) continue;

    const matchesTarget =
      !jobIds ||
      Array.from(jobIds).some(
        (jobId) =>
          base.startsWith(`${jobId}.zip.`) ||
          base.startsWith(`${jobId}-part-`),
      );
    if (!matchesTarget) continue;

    try {
      await fs.unlink(filePath);
      removed.push(filePath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") {
        console.warn(
          `[recovery] Failed to remove partial temp file "${filePath}":`,
          err,
        );
      }
    }
  }

  return removed;
}

/**
 * Marks all export jobs stuck in `"processing"` as `"failed"` with a readable
 * error message and removes any partial output files (FR-059).
 * Safe and idempotent to invoke repeatedly.
 */
export async function recoverStuckExportJobs(
  options: RecoveryOptions = {},
): Promise<RecoveryResult> {
  const now = options.now ?? new Date();
  const errorMessage = options.errorMessage ?? STUCK_PROCESSING_JOB_ERROR;
  const removePartialTempFiles = options.removePartialTempFiles ?? true;

  const stuckJobs = await db
    .update(exportJobs)
    .set({
      status: "failed",
      archiveUrl: null,
      archiveUrls: null,
      errorMessage,
      updatedAt: now,
    })
    .where(eq(exportJobs.status, "processing"))
    .returning({
      id: exportJobs.id,
      archiveUrl: exportJobs.archiveUrl,
      archiveUrls: exportJobs.archiveUrls,
    });

  const recoveredJobIds = stuckJobs.map((job) => job.id);
  const removedFiles: string[] = [];

  for (const job of stuckJobs) {
    for (const archiveUrl of resolveExportArchiveUrls(job)) {
      try {
        const absPath = resolveStorageKey(archiveUrl);
        await fs.unlink(absPath);
        removedFiles.push(absPath);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== "ENOENT") {
          console.warn(
            `[recovery] Failed to unlink partial archive "${archiveUrl}":`,
            err,
          );
        }
      }
    }
  }

  if (removePartialTempFiles && recoveredJobIds.length > 0) {
    const removedTemps = await cleanupPartialTempFilesOnDisk(
      new Set(recoveredJobIds),
    );
    removedFiles.push(...removedTemps);
  }

  if (recoveredJobIds.length > 0) {
    console.info(
      `[recovery] Marked ${recoveredJobIds.length} stuck processing export job(s) as failed.`,
    );
  }

  return {
    recoveredJobIds,
    recoveredCount: recoveredJobIds.length,
    removedFiles,
    ranAt: now.toISOString(),
  };
}

/**
 * Runs startup recovery at most once per Node.js process lifecycle.
 * Concurrent or repeated callers receive the same result promise.
 */
export function runStartupRecoveryOnce(
  options: RecoveryOptions = {},
): Promise<RecoveryResult> {
  if (!globalForRecovery.__certificatStartupRecoveryPromise) {
    globalForRecovery.__certificatStartupRecoveryPromise =
      recoverStuckExportJobs(options).catch((err) => {
        // Clear cached promise on transient failure so a retry can succeed
        globalForRecovery.__certificatStartupRecoveryPromise = undefined;
        throw err;
      });
  }
  return globalForRecovery.__certificatStartupRecoveryPromise;
}

export function resetStartupRecoveryStateForTests(): void {
  globalForRecovery.__certificatStartupRecoveryPromise = undefined;
}
