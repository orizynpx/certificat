import fs from "node:fs/promises";
import path from "node:path";
import { getCategoryDir } from "@/lib/storage";

/**
 * In-memory active bulk export abort registry (T032, FR-060).
 *
 * Ensures that when a user deletes a design or cancels/deletes an ephemeral
 * dataset while an export job is `pending` or `processing`, all linked in-memory
 * workers receive an immediate abort signal, stop rendering, remove any generated
 * or partial files, and discard ephemeral rows from memory.
 */

export const DESIGN_DELETED_EXPORT_REASON =
  "Export aborted because the design was deleted.";
export const DATASET_DELETED_EXPORT_REASON =
  "Export aborted because the dataset was removed.";

interface ActiveExportEntry {
  jobId: string;
  designId: string;
  userId: string;
  controller: AbortController;
  reason: string | null;
}

export interface ActiveExportHandle {
  readonly signal: AbortSignal;
  isAborted: () => boolean;
  getReason: () => string | null;
  unregister: () => void;
}

const globalForActiveExports = globalThis as unknown as {
  __certificatActiveExports?: Map<string, ActiveExportEntry>;
};

function getRegistry(): Map<string, ActiveExportEntry> {
  if (!globalForActiveExports.__certificatActiveExports) {
    globalForActiveExports.__certificatActiveExports = new Map();
  }
  return globalForActiveExports.__certificatActiveExports;
}

/**
 * Registers an in-flight export job so it can be aborted immediately if its
 * parent design or dataset is deleted mid-run.
 */
export function registerActiveExportJob(
  jobId: string,
  designId: string,
  userId: string,
): ActiveExportHandle {
  const registry = getRegistry();
  const entry: ActiveExportEntry = {
    jobId,
    designId,
    userId,
    controller: new AbortController(),
    reason: null,
  };
  registry.set(jobId, entry);

  return {
    signal: entry.controller.signal,
    isAborted: () => entry.controller.signal.aborted,
    getReason: () => entry.reason,
    unregister: () => {
      if (registry.get(jobId) === entry) {
        registry.delete(jobId);
      }
    },
  };
}

/**
 * Immediately aborts all active in-memory export jobs referencing `designId`
 * (optionally scoped to `userId`). Returns the list of aborted job IDs.
 */
export function abortActiveExportsForDesign(
  designId: string,
  reason = DESIGN_DELETED_EXPORT_REASON,
  userId?: string,
): string[] {
  const registry = getRegistry();
  const abortedIds: string[] = [];

  for (const entry of registry.values()) {
    if (entry.designId !== designId) continue;
    if (userId && entry.userId !== userId) continue;

    if (!entry.controller.signal.aborted) {
      entry.reason = reason;
      entry.controller.abort(reason);
    }
    abortedIds.push(entry.jobId);
  }

  return abortedIds;
}

/**
 * Immediately aborts a specific active in-memory export job (e.g. when its
 * ephemeral dataset is removed or cancelled by the user).
 */
export function abortActiveExportJob(
  jobId: string,
  reason = DATASET_DELETED_EXPORT_REASON,
  userId?: string,
): boolean {
  const registry = getRegistry();
  const entry = registry.get(jobId);
  if (!entry) return false;
  if (userId && entry.userId !== userId) return false;

  if (!entry.controller.signal.aborted) {
    entry.reason = reason;
    entry.controller.abort(reason);
  }
  return true;
}

/**
 * Removes any partial `.tmp` or completed `.zip` files (including multi-part
 * archives such as `<jobId>-part-N.zip`) belonging to the given `jobIds`
 * inside a user's `exports/<userId>/` storage directory.
 */
export async function removeExportArtifactsForJobs(
  userId: string,
  jobIds: readonly string[],
  exportsDir = getCategoryDir("exports"),
): Promise<string[]> {
  if (jobIds.length === 0) return [];
  const userDir = path.resolve(exportsDir, userId);
  const relative = path.relative(exportsDir, userDir);
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return [];
  }

  let entries: string[];
  try {
    entries = await fs.readdir(userDir);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return [];
    throw err;
  }

  const removed: string[] = [];
  for (const name of entries) {
    const matches = jobIds.some(
      (jobId) =>
        name === `${jobId}.zip` ||
        name.startsWith(`${jobId}.zip.`) ||
        name.startsWith(`${jobId}-part-`),
    );
    if (!matches) continue;

    const fullPath = path.join(userDir, name);
    try {
      await fs.unlink(fullPath);
      removed.push(fullPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") {
        console.warn(
          `[export-abort] Failed to unlink artifact "${fullPath}":`,
          err,
        );
      }
    }
  }

  return removed;
}

export function getActiveExportJobCount(): number {
  return getRegistry().size;
}
