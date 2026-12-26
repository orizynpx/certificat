import fs from "node:fs/promises";
import path from "node:path";
import { and, eq, gt, isNotNull, lte } from "drizzle-orm";
import { db } from "@/db/client";
import { exportJobs } from "@/db/schema";
import { resolveExportArchiveUrls } from "@/lib/export/archives";
import {
  getCategoryDir,
  resolveStorageKey,
  toStorageKey,
} from "@/lib/storage";

/**
 * Scheduled retention cleanup worker for export archives and orphaned files
 * (T030, Principle VII, FR-054, SC-007).
 *
 * - Deletes ZIP archives (including all multi-part files) whose
 *   `export_jobs.expires_at` retention window (24–72h) has passed and clears
 *   `archive_url`/`archive_urls` so expired exports are no longer downloadable.
 * - Prunes orphaned `.zip` files and stale `.tmp` files inside the `exports/`
 *   storage directory that are not referenced by any active non-expired export job.
 */

export const DEFAULT_CLEANUP_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
export const MIN_CLEANUP_INTERVAL_MS = 60 * 1000; // 1 minute
export const DEFAULT_ORPHAN_TEMP_GRACE_MS = 15 * 60 * 1000; // 15 minutes

export interface CleanupOptions {
  /** Timestamp override for deterministic testing. */
  now?: Date;
  /** Minimum age (ms) before an unreferenced `.tmp` file is treated as orphaned. */
  orphanTempGraceMs?: number;
}

export interface ExpiredArchivesCleanupResult {
  expiredJobsCleared: number;
  removedArchiveKeys: string[];
  errors: string[];
}

export interface OrphanFilesCleanupResult {
  removedOrphanedFiles: string[];
  removedEmptyDirs: string[];
  errors: string[];
}

export interface RetentionCleanupResult {
  expiredJobsCleared: number;
  removedArchiveKeys: string[];
  removedOrphanedFiles: string[];
  removedEmptyDirs: string[];
  errors: string[];
  ranAt: string;
}

export interface CleanupSchedulerOptions extends CleanupOptions {
  /** Interval in milliseconds between cleanup sweeps. Defaults to 1 hour. */
  intervalMs?: number;
  /** When true, runs an initial cleanup sweep immediately upon starting. */
  runImmediately?: boolean;
}

const globalForCleanup = globalThis as unknown as {
  __certificatCleanupTimer?: ReturnType<typeof setInterval>;
  __certificatCleanupRunning?: boolean;
};

export function getConfiguredCleanupIntervalMs(): number {
  const raw = process.env.EXPORT_CLEANUP_INTERVAL_MS;
  if (!raw) return DEFAULT_CLEANUP_INTERVAL_MS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < MIN_CLEANUP_INTERVAL_MS) {
    return DEFAULT_CLEANUP_INTERVAL_MS;
  }
  return parsed;
}

async function listDirectoryTree(
  rootDir: string,
): Promise<{ files: string[]; subdirs: string[] }> {
  const files: string[] = [];
  const subdirs: string[] = [];

  async function walk(currentDir: string) {
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") return;
      throw err;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        subdirs.push(fullPath);
        await walk(fullPath);
      } else if (entry.isFile()) {
        files.push(fullPath);
      }
    }
  }

  await walk(rootDir);
  return { files, subdirs };
}

/**
 * Pure filesystem helper that prunes any `.zip` archive in `exports/` not present in
 * `referencedArchiveKeys`, plus any `.tmp` file older than `orphanTempGraceMs`, and
 * removes empty user subdirectories afterwards.
 */
export async function pruneOrphanedExportFilesOnDisk(
  referencedArchiveKeys: ReadonlySet<string>,
  options: {
    now?: Date;
    orphanTempGraceMs?: number;
    exportsDir?: string;
  } = {},
): Promise<OrphanFilesCleanupResult> {
  const now = options.now ?? new Date();
  const orphanTempGraceMs =
    options.orphanTempGraceMs ?? DEFAULT_ORPHAN_TEMP_GRACE_MS;
  const exportsDir = options.exportsDir ?? getCategoryDir("exports");

  const removedOrphanedFiles: string[] = [];
  const removedEmptyDirs: string[] = [];
  const errors: string[] = [];

  const { files, subdirs } = await listDirectoryTree(exportsDir);

  for (const filePath of files) {
    const relative = path.relative(exportsDir, filePath);
    const segments = relative.split(path.sep).filter(Boolean);
    if (segments.length === 0) continue;

    let storageKey: string;
    try {
      storageKey = toStorageKey("exports", ...segments);
    } catch {
      continue;
    }

    const lowerName = path.basename(filePath).toLowerCase();

    if (lowerName.endsWith(".tmp")) {
      try {
        const stat = await fs.stat(filePath);
        const ageMs = now.getTime() - stat.mtimeMs;
        if (ageMs >= orphanTempGraceMs) {
          await fs.unlink(filePath);
          removedOrphanedFiles.push(storageKey);
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== "ENOENT") {
          errors.push(
            `Failed to prune stale temp file "${storageKey}": ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      continue;
    }

    if (!referencedArchiveKeys.has(storageKey)) {
      try {
        await fs.unlink(filePath);
        removedOrphanedFiles.push(storageKey);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== "ENOENT") {
          errors.push(
            `Failed to remove orphaned export file "${storageKey}": ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }
  }

  // Remove empty nested user directories deepest-first (never removing root `exportsDir`)
  const deepestFirst = [...subdirs].sort((a, b) => b.length - a.length);
  for (const dirPath of deepestFirst) {
    try {
      const remaining = await fs.readdir(dirPath);
      if (remaining.length === 0) {
        await fs.rmdir(dirPath);
        removedEmptyDirs.push(dirPath);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT" && code !== "ENOTEMPTY") {
        errors.push(
          `Failed to remove empty directory "${dirPath}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  return {
    removedOrphanedFiles,
    removedEmptyDirs,
    errors,
  };
}

/**
 * Deletes local ZIP archives (all parts) for all export jobs whose `expires_at`
 * timestamp has elapsed and nulls out `export_jobs.archive_url` /
 * `archive_urls` (FR-054, SC-007).
 */
export async function cleanupExpiredExportArchives(
  options: CleanupOptions = {},
): Promise<ExpiredArchivesCleanupResult> {
  const now = options.now ?? new Date();
  const removedArchiveKeys: string[] = [];
  const errors: string[] = [];

  const expiredJobs = await db
    .select({
      id: exportJobs.id,
      archiveUrl: exportJobs.archiveUrl,
      archiveUrls: exportJobs.archiveUrls,
    })
    .from(exportJobs)
    .where(and(lte(exportJobs.expiresAt, now), isNotNull(exportJobs.archiveUrl)));

  let expiredJobsCleared = 0;

  for (const job of expiredJobs) {
    const archiveUrls = resolveExportArchiveUrls(job);
    if (archiveUrls.length === 0) continue;

    let failedToUnlink = false;
    for (const archiveUrl of archiveUrls) {
      try {
        const absPath = resolveStorageKey(archiveUrl);
        await fs.unlink(absPath);
        removedArchiveKeys.push(archiveUrl);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== "ENOENT") {
          errors.push(
            `Failed to unlink expired archive "${archiveUrl}" for job ${job.id}: ${err instanceof Error ? err.message : String(err)}`,
          );
          // Do not null out archive URLs if unlink failed unexpectedly so next sweep retries
          failedToUnlink = true;
        }
      }
    }

    if (failedToUnlink) continue;

    await db
      .update(exportJobs)
      .set({
        archiveUrl: null,
        archiveUrls: null,
        updatedAt: now,
      })
      .where(eq(exportJobs.id, job.id));

    expiredJobsCleared += 1;
  }

  return {
    expiredJobsCleared,
    removedArchiveKeys,
    errors,
  };
}

/**
 * Removes orphaned export archives on disk that are not referenced by any
 * active, non-expired `export_jobs` record.
 */
export async function cleanupOrphanedExportFiles(
  options: CleanupOptions = {},
): Promise<OrphanFilesCleanupResult> {
  const now = options.now ?? new Date();

  const activeRows = await db
    .select({
      archiveUrl: exportJobs.archiveUrl,
      archiveUrls: exportJobs.archiveUrls,
    })
    .from(exportJobs)
    .where(and(gt(exportJobs.expiresAt, now), isNotNull(exportJobs.archiveUrl)));

  const referencedKeys = new Set<string>(
    activeRows.flatMap((row) => resolveExportArchiveUrls(row)),
  );

  return pruneOrphanedExportFilesOnDisk(referencedKeys, {
    now,
    orphanTempGraceMs: options.orphanTempGraceMs,
  });
}

/**
 * Executes a full retention cleanup sweep:
 * 1. Deletes archives for all expired export jobs (`expires_at <= now`).
 * 2. Prunes any orphaned `.zip` or stale `.tmp` files under `exports/`.
 *
 * Overlapping calls are skipped safely.
 */
export async function runRetentionCleanup(
  options: CleanupOptions = {},
): Promise<RetentionCleanupResult> {
  const now = options.now ?? new Date();

  if (globalForCleanup.__certificatCleanupRunning) {
    return {
      expiredJobsCleared: 0,
      removedArchiveKeys: [],
      removedOrphanedFiles: [],
      removedEmptyDirs: [],
      errors: [],
      ranAt: now.toISOString(),
    };
  }

  globalForCleanup.__certificatCleanupRunning = true;
  try {
    const expired = await cleanupExpiredExportArchives(options);
    const orphaned = await cleanupOrphanedExportFiles(options);

    if (
      expired.expiredJobsCleared > 0 ||
      orphaned.removedOrphanedFiles.length > 0
    ) {
      console.info(
        `[cleanup] Cleared ${expired.expiredJobsCleared} expired export archive(s) and pruned ${orphaned.removedOrphanedFiles.length} orphaned file(s).`,
      );
    }

    return {
      expiredJobsCleared: expired.expiredJobsCleared,
      removedArchiveKeys: expired.removedArchiveKeys,
      removedOrphanedFiles: orphaned.removedOrphanedFiles,
      removedEmptyDirs: orphaned.removedEmptyDirs,
      errors: [...expired.errors, ...orphaned.errors],
      ranAt: now.toISOString(),
    };
  } finally {
    globalForCleanup.__certificatCleanupRunning = false;
  }
}

/**
 * Starts the periodic background retention cleanup scheduler (singleton per process).
 * Calls `.unref()` on the interval timer so it never blocks graceful Node.js shutdown.
 */
export function startRetentionCleanupScheduler(
  options: CleanupSchedulerOptions = {},
): void {
  if (globalForCleanup.__certificatCleanupTimer) {
    return;
  }

  const intervalMs = Math.max(
    MIN_CLEANUP_INTERVAL_MS,
    options.intervalMs ?? getConfiguredCleanupIntervalMs(),
  );

  const tick = () => {
    void runRetentionCleanup({
      orphanTempGraceMs: options.orphanTempGraceMs,
    }).catch((err) => {
      console.error("[cleanup] Scheduled retention cleanup failed:", err);
    });
  };

  if (options.runImmediately) {
    tick();
  }

  const timer = setInterval(tick, intervalMs);
  if (typeof timer.unref === "function") {
    timer.unref();
  }

  globalForCleanup.__certificatCleanupTimer = timer;
}

/**
 * Stops the periodic retention cleanup scheduler (used for graceful shutdown and tests).
 */
export function stopRetentionCleanupScheduler(): void {
  if (globalForCleanup.__certificatCleanupTimer) {
    clearInterval(globalForCleanup.__certificatCleanupTimer);
    globalForCleanup.__certificatCleanupTimer = undefined;
  }
}

export function isRetentionCleanupSchedulerRunning(): boolean {
  return Boolean(globalForCleanup.__certificatCleanupTimer);
}
