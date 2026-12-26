"use server";

import fs from "node:fs/promises";
import path from "node:path";
import { and, asc, desc, eq } from "drizzle-orm";
import { after } from "next/server";
import { db } from "@/db/client";
import {
  designElements,
  designs,
  exportJobs,
  type ExportFormat,
  type ExportJobStatus,
} from "@/db/schema";
import {
  DatasetParseError,
  parseDatasetText,
  type DatasetSourceType,
  type DelimiterOption,
} from "@/lib/datasets/parser";
import {
  validateDataset,
  type DatasetValidationIssue,
} from "@/lib/datasets/validator";
import {
  buildArchiveStorageFilename,
  buildExportDownloadUrls,
  resolveExportArchiveUrls,
} from "@/lib/export/archives";
import {
  buildBulkExportZipParts,
  computeExportExpiresAt,
  ExportAbortedError,
  type BulkExportRowPayload,
  type BulkRenderableElement,
} from "@/lib/export/bulk-zip";
import { createUserCustomFontLoader } from "@/lib/rendering/server-font-loader";
import {
  initStorage,
  resolveStoragePath,
  toStorageKey,
} from "@/lib/storage";
import {
  assertStorageKeyOwnership,
  AuthError,
  requireAuth,
  requireOwnedDesign,
  requireOwnedExportJob,
} from "@/server/auth-guard";
import {
  abortActiveExportJob,
  DATASET_DELETED_EXPORT_REASON,
  registerActiveExportJob,
  removeExportArtifactsForJobs,
} from "@/server/workers/export-abort";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const VALID_FORMATS = new Set<ExportFormat>(["png", "jpeg", "pdf"]);

export interface StartBulkExportInput {
  designId: string;
  format: ExportFormat;
  filenamePattern?: string;
  /** Raw dataset text (from an uploaded CSV/TXT file or pasted text block). */
  rawDatasetText: string;
  source: DatasetSourceType;
  delimiter?: DelimiterOption;
  hasHeaderRow?: boolean;
  /** Transient mapping from design placeholder `field_key` -> dataset column header. */
  columnMapping: Record<string, string>;
  /** Optional 0-based subset of rows to export; exports all rows when omitted. */
  rowIndices?: number[];
}

export type StartBulkExportResult =
  | {
      ok: true;
      status: 202;
      jobId: string;
      jobStatus: ExportJobStatus;
      totalCount: number;
      expiresAt: string;
    }
  | {
      ok: false;
      status: 400 | 401 | 403 | 404 | 500;
      error: string;
      issues?: DatasetValidationIssue[];
    };

export interface ExportJobStatusDTO {
  id: string;
  designId: string;
  format: ExportFormat;
  status: ExportJobStatus;
  processedCount: number;
  totalCount: number;
  filenamePattern: string;
  errorMessage: string | null;
  expiresAt: string;
  isExpired: boolean;
  /** First archive part download URL (backwards-compatible singular field). */
  downloadUrl: string | null;
  /** All sequential ZIP part download URLs (one for single-part exports). */
  downloadUrls: string[];
  createdAt: string;
  updatedAt: string;
}

interface BackgroundBulkExportContext {
  jobId: string;
  userId: string;
  designId: string;
  backgroundUrl: string;
  canvasWidth: number;
  canvasHeight: number;
  elements: BulkRenderableElement[];
  format: ExportFormat;
  filenamePattern: string;
  ephemeralRows: BulkExportRowPayload[];
}

async function isJobOrDesignDeleted(
  jobId: string,
  designId: string,
  userId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: exportJobs.id, status: exportJobs.status })
    .from(exportJobs)
    .innerJoin(designs, eq(exportJobs.designId, designs.id))
    .where(
      and(
        eq(exportJobs.id, jobId),
        eq(exportJobs.designId, designId),
        eq(exportJobs.userId, userId),
      ),
    )
    .limit(1);

  return !row || row.status === "failed";
}

/**
 * Executes an asynchronous bulk export job in-memory and writes the resulting
 * ZIP archive(s) into the local Docker Named Volume
 * (`exports/<userId>/<jobId>.zip` and, when split, `<jobId>-part-N.zip`).
 *
 * Large exports are automatically split into sequential ZIP parts under 2 GB,
 * with no artificial row cap (FR-056).
 *
 * Guarantees per FR-033, FR-034, FR-051, FR-052, and FR-060:
 * - Zero recipient rows are ever persisted in PostgreSQL.
 * - All in-memory recipient row payloads are explicitly cleared in `finally`.
 * - Progress (`processed_count`) is updated while running.
 * - Aborts cleanly if the parent design is deleted mid-run.
 */
async function runBulkExportWorker(
  ctx: BackgroundBulkExportContext,
): Promise<void> {
  const activeHandle = registerActiveExportJob(
    ctx.jobId,
    ctx.designId,
    ctx.userId,
  );
  const tempFilePaths = new Set<string>();
  const finalFilePaths = new Set<string>();

  const checkShouldAbort = async () => {
    if (activeHandle.isAborted()) return true;
    return isJobOrDesignDeleted(ctx.jobId, ctx.designId, ctx.userId);
  };

  try {
    // Transition job from pending -> processing
    const [started] = await db
      .update(exportJobs)
      .set({
        status: "processing",
        processedCount: 0,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(exportJobs.id, ctx.jobId),
          eq(exportJobs.userId, ctx.userId),
          eq(exportJobs.status, "pending"),
        ),
      )
      .returning({ id: exportJobs.id });

    if (!started || activeHandle.isAborted()) {
      // Job was already aborted or deleted before worker started
      return;
    }

    const bgPath = assertStorageKeyOwnership(ctx.backgroundUrl, ctx.userId, [
      "backgrounds",
    ]);
    const backgroundBuffer = await fs.readFile(bgPath);

    await initStorage();

    const totalCount = ctx.ephemeralRows.length;
    const progressFlushInterval = totalCount > 25 ? 5 : 1;
    const archiveUrls: string[] = [];

    const { processedCount } = await buildBulkExportZipParts({
      backgroundBuffer,
      canvasWidth: ctx.canvasWidth,
      canvasHeight: ctx.canvasHeight,
      elements: ctx.elements,
      rows: ctx.ephemeralRows,
      format: ctx.format,
      filenamePattern: ctx.filenamePattern,
      ownerUserId: ctx.userId,
      loadCustomFontBytes: createUserCustomFontLoader(ctx.userId),
      shouldAbort: checkShouldAbort,
      onRowProcessed: async (count) => {
        if (count % progressFlushInterval === 0 || count === totalCount) {
          await db
            .update(exportJobs)
            .set({
              processedCount: count,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(exportJobs.id, ctx.jobId),
                eq(exportJobs.userId, ctx.userId),
              ),
            );
        }
      },
      onPartReady: async (part) => {
        const filename = buildArchiveStorageFilename(
          ctx.jobId,
          part.partNumber,
        );
        const finalFilePath = resolveStoragePath(
          "exports",
          ctx.userId,
          filename,
        );
        await fs.mkdir(path.dirname(finalFilePath), { recursive: true });

        const tempFilePath = `${finalFilePath}.${process.pid}.${Date.now()}.tmp`;
        tempFilePaths.add(tempFilePath);
        await fs.writeFile(tempFilePath, part.zipBuffer);

        // Check before publishing each part in case design/dataset was deleted
        if (await checkShouldAbort()) {
          throw new ExportAbortedError(
            activeHandle.getReason() ??
              "Export aborted because the design or dataset was deleted.",
          );
        }

        await fs.rename(tempFilePath, finalFilePath);
        tempFilePaths.delete(tempFilePath);
        finalFilePaths.add(finalFilePath);
        archiveUrls.push(toStorageKey("exports", ctx.userId, filename));
      },
    });

    if (archiveUrls.length === 0) {
      throw new Error("Bulk export produced no ZIP archives.");
    }

    await db
      .update(exportJobs)
      .set({
        status: "completed",
        processedCount,
        archiveUrl: archiveUrls[0],
        archiveUrls,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(
        and(eq(exportJobs.id, ctx.jobId), eq(exportJobs.userId, ctx.userId)),
      );
  } catch (error) {
    // Clean up any partial archive files on failure or abort
    for (const tempFilePath of tempFilePaths) {
      await fs.unlink(tempFilePath).catch(() => undefined);
    }
    for (const finalFilePath of finalFilePaths) {
      await fs.unlink(finalFilePath).catch(() => undefined);
    }
    await removeExportArtifactsForJobs(ctx.userId, [ctx.jobId]).catch(
      () => undefined,
    );

    const message =
      activeHandle.getReason() ??
      (error instanceof Error && error.message
        ? error.message
        : "Bulk export failed due to an unexpected error.");

    try {
      await db
        .update(exportJobs)
        .set({
          status: "failed",
          archiveUrl: null,
          archiveUrls: null,
          errorMessage: message,
          updatedAt: new Date(),
        })
        .where(
          and(eq(exportJobs.id, ctx.jobId), eq(exportJobs.userId, ctx.userId)),
        );
    } catch {
      // Ignore if the export_jobs row was already cascade-deleted with the design
    }
  } finally {
    activeHandle.unregister();
    // Immediately discard all ephemeral recipient row data from server memory (FR-034)
    ctx.ephemeralRows.length = 0;
  }
}

function scheduleBackgroundExport(ctx: BackgroundBulkExportContext): void {
  try {
    after(() => runBulkExportWorker(ctx));
  } catch {
    // Fallback when invoked outside a Next.js HTTP request scope
    void runBulkExportWorker(ctx);
  }
}

/**
 * Authenticated Server Action starting an asynchronous bulk ZIP export job (T024).
 *
 * Parses and validates ephemeral dataset input in-memory, creates an `export_jobs`
 * record with zero recipient rows in PostgreSQL, and schedules the JSZip worker.
 */
export async function startBulkExportAction(
  input: StartBulkExportInput,
): Promise<StartBulkExportResult> {
  try {
    const session = await requireAuth();

    if (!UUID_REGEX.test(input.designId)) {
      return {
        ok: false,
        status: 400,
        error: "Invalid design identifier.",
      };
    }

    if (!VALID_FORMATS.has(input.format)) {
      return {
        ok: false,
        status: 400,
        error: "Invalid export format. Choose png, jpeg, or pdf.",
      };
    }

    const design = await requireOwnedDesign(input.designId, session.user.id);
    const elements = await db
      .select()
      .from(designElements)
      .where(eq(designElements.designId, design.id))
      .orderBy(asc(designElements.zIndex), asc(designElements.createdAt));

    const placeholderKeys = Array.from(
      new Set(
        elements
          .filter(
            (el) => el.type === "placeholder" && Boolean(el.fieldKey?.trim()),
          )
          .map((el) => el.fieldKey!.trim()),
      ),
    );

    // Parse ephemeral dataset completely in-memory (FR-031–FR-033)
    const parsed = parseDatasetText(input.rawDatasetText, {
      source: input.source,
      delimiter: input.delimiter ?? "auto",
      hasHeaderRow: input.hasHeaderRow,
    });

    const validation = validateDataset(parsed, {
      placeholderKeys,
      columnMapping: input.columnMapping ?? {},
      selectedRowIndices: input.rowIndices,
    });

    if (!validation.valid) {
      return {
        ok: false,
        status: 400,
        error: validation.summary ?? "Dataset validation failed.",
        issues: validation.errors,
      };
    }

    const selectedRows =
      input.rowIndices !== undefined
        ? (() => {
            const indexSet = new Set(input.rowIndices);
            return parsed.rows.filter((row) => indexSet.has(row.rowIndex));
          })()
        : parsed.rows;

    if (selectedRows.length === 0) {
      return {
        ok: false,
        status: 400,
        error: "Select at least one row to export.",
      };
    }

    // Build transient row payloads in memory (never written to DB)
    const ephemeralRows: BulkExportRowPayload[] = selectedRows.map((row) => {
      const placeholderData: Record<string, string> = {};
      for (const fieldKey of placeholderKeys) {
        const mappedHeader = input.columnMapping[fieldKey];
        placeholderData[fieldKey] = mappedHeader
          ? (row.values[mappedHeader] ?? "")
          : "";
      }

      // Allow filename patterns to reference either placeholder keys OR raw dataset headers
      const filenameTokens: Record<string, string> = {
        ...row.values,
        ...placeholderData,
      };

      return {
        placeholderData,
        filenameTokens,
      };
    });

    const defaultPattern =
      placeholderKeys.length > 0
        ? `{${placeholderKeys[0]}}_certificate`
        : `${design.title.replace(/[^a-z0-9-_]+/gi, "_") || "design"}`;
    const filenamePattern =
      input.filenamePattern?.trim() || defaultPattern;

    const now = new Date();
    const expiresAt = computeExportExpiresAt(now);

    const [createdJob] = await db
      .insert(exportJobs)
      .values({
        userId: session.user.id,
        designId: design.id,
        format: input.format,
        status: "pending",
        processedCount: 0,
        totalCount: ephemeralRows.length,
        filenamePattern,
        archiveUrl: null,
        archiveUrls: null,
        errorMessage: null,
        expiresAt,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    scheduleBackgroundExport({
      jobId: createdJob.id,
      userId: session.user.id,
      designId: design.id,
      backgroundUrl: design.backgroundUrl,
      canvasWidth: design.canvasWidth,
      canvasHeight: design.canvasHeight,
      elements,
      format: input.format,
      filenamePattern,
      ephemeralRows,
    });

    return {
      ok: true,
      status: 202,
      jobId: createdJob.id,
      jobStatus: createdJob.status,
      totalCount: createdJob.totalCount,
      expiresAt: createdJob.expiresAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof DatasetParseError) {
      return {
        ok: false,
        status: 400,
        error: error.message,
      };
    }

    if (error instanceof AuthError) {
      return {
        ok: false,
        status: error.statusCode,
        error: error.message,
      };
    }

    console.error("[startBulkExportAction] Failed to start bulk export:", error);
    return {
      ok: false,
      status: 500,
      error: "Failed to start bulk export job.",
    };
  }
}

function serializeExportJob(
  job: typeof exportJobs.$inferSelect,
): ExportJobStatusDTO {
  const isExpired = job.expiresAt.getTime() <= Date.now();
  const archiveUrls = resolveExportArchiveUrls(job);
  const canDownload =
    job.status === "completed" && archiveUrls.length > 0 && !isExpired;
  const downloadUrls = canDownload
    ? buildExportDownloadUrls(job.id, archiveUrls)
    : [];

  return {
    id: job.id,
    designId: job.designId,
    format: job.format,
    status: job.status,
    processedCount: job.processedCount,
    totalCount: job.totalCount,
    filenamePattern: job.filenamePattern,
    errorMessage: job.errorMessage,
    expiresAt: job.expiresAt.toISOString(),
    isExpired,
    downloadUrl: downloadUrls[0] ?? null,
    downloadUrls,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

/**
 * Loads the current status of a user-owned export job (enforcing Principle II).
 */
export async function getExportJobStatusAction(
  jobId: string,
): Promise<ExportJobStatusDTO> {
  if (!UUID_REGEX.test(jobId)) {
    throw new AuthError(404, "Export job not found.");
  }
  const job = await requireOwnedExportJob(jobId);
  return serializeExportJob(job);
}

/**
 * Lists recent export jobs for a user-owned design.
 */
export async function listDesignExportJobsAction(
  designId: string,
): Promise<ExportJobStatusDTO[]> {
  const session = await requireAuth();
  if (!UUID_REGEX.test(designId)) {
    throw new AuthError(404, "Design not found.");
  }
  await requireOwnedDesign(designId, session.user.id);

  const jobs = await db
    .select()
    .from(exportJobs)
    .where(
      and(
        eq(exportJobs.designId, designId),
        eq(exportJobs.userId, session.user.id),
      ),
    )
    .orderBy(desc(exportJobs.createdAt))
    .limit(20);

  return jobs.map(serializeExportJob);
}

export type AbortExportJobResult =
  | {
      ok: true;
      status: 200;
      jobId: string;
      notification: string;
    }
  | {
      ok: false;
      status: 400 | 401 | 403 | 404 | 500;
      error: string;
    };

/**
 * Aborts a user-owned export job (e.g. when its dataset is removed/cancelled),
 * marks it `failed` with a clear reason, removes generated/partial archive files,
 * and returns a user-facing notification (FR-060, T032).
 */
export async function abortExportJobAction(
  jobId: string,
  reason = DATASET_DELETED_EXPORT_REASON,
): Promise<AbortExportJobResult> {
  if (!UUID_REGEX.test(jobId)) {
    return { ok: false, status: 400, error: "Invalid export job identifier." };
  }

  try {
    const session = await requireAuth();
    const job = await requireOwnedExportJob(jobId, session.user.id);
    const cleanedReason = reason.trim() || DATASET_DELETED_EXPORT_REASON;

    // Signal active in-memory worker to stop immediately
    abortActiveExportJob(job.id, cleanedReason, session.user.id);

    await db
      .update(exportJobs)
      .set({
        status: "failed",
        archiveUrl: null,
        archiveUrls: null,
        errorMessage: cleanedReason,
        updatedAt: new Date(),
      })
      .where(
        and(eq(exportJobs.id, job.id), eq(exportJobs.userId, session.user.id)),
      );

    for (const archiveUrl of resolveExportArchiveUrls(job)) {
      try {
        const absPath = assertStorageKeyOwnership(
          archiveUrl,
          session.user.id,
          ["exports"],
        );
        await fs.unlink(absPath);
      } catch {
        // Ignore ENOENT or already-removed files
      }
    }

    await removeExportArtifactsForJobs(session.user.id, [job.id]).catch(
      () => undefined,
    );

    return {
      ok: true,
      status: 200,
      jobId: job.id,
      notification: cleanedReason,
    };
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        ok: false,
        status: error.statusCode,
        error: error.message,
      };
    }
    console.error("[abortExportJobAction] Failed to abort export job:", error);
    return {
      ok: false,
      status: 500,
      error: "Failed to abort export job.",
    };
  }
}
