import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { exportJobs } from "@/db/schema";
import {
  buildExportDownloadUrls,
  resolveExportArchiveUrls,
} from "@/lib/export/archives";
import { AuthError, requireAuth } from "@/server/auth-guard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Lists recent export jobs owned by the authenticated user (optionally filtered by `designId`).
 * Enforces server-side ownership per Constitution Principle II.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const designId = searchParams.get("designId")?.trim();

  try {
    const session = await requireAuth();

    if (designId && !UUID_REGEX.test(designId)) {
      return NextResponse.json(
        { error: "Invalid designId query parameter." },
        { status: 400 },
      );
    }

    const whereClause = designId
      ? and(
          eq(exportJobs.userId, session.user.id),
          eq(exportJobs.designId, designId),
        )
      : eq(exportJobs.userId, session.user.id);

    const rows = await db
      .select()
      .from(exportJobs)
      .where(whereClause)
      .orderBy(desc(exportJobs.createdAt))
      .limit(25);

    const nowMs = Date.now();
    const jobs = rows.map((job) => {
      const isExpired = job.expiresAt.getTime() <= nowMs;
      const archiveUrls = resolveExportArchiveUrls(job);
      const canDownload =
        job.status === "completed" && archiveUrls.length > 0 && !isExpired;
      const downloadUrls = canDownload
        ? buildExportDownloadUrls(job.id, archiveUrls)
        : [];

      return {
        id: job.id,
        design_id: job.designId,
        format: job.format,
        status: job.status,
        processed_count: job.processedCount,
        total_count: job.totalCount,
        filename_pattern: job.filenamePattern,
        error_message: job.errorMessage,
        download_url: downloadUrls[0] ?? null,
        download_urls: downloadUrls,
        expires_at: job.expiresAt.toISOString(),
        is_expired: isExpired,
        created_at: job.createdAt.toISOString(),
        updated_at: job.updatedAt.toISOString(),
      };
    });

    return NextResponse.json(
      { jobs },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("[GET /api/exports] Failed to list export jobs:", error);
    return NextResponse.json(
      { error: "Failed to list export jobs." },
      { status: 500 },
    );
  }
}
