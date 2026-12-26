import { NextResponse } from "next/server";
import {
  abortExportJobAction,
  getExportJobStatusAction,
} from "@/server/actions/export-bulk";
import { AuthError } from "@/server/auth-guard";

/**
 * Checks status and progress of a user-owned bulk export job.
 * Contract: `GET /api/exports/{jobId}` (`contracts/api-spec.md`).
 */
export async function GET(
  _request: Request,
  context: RouteContext<"/api/exports/[jobId]">,
) {
  try {
    const { jobId } = await context.params;
    const job = await getExportJobStatusAction(jobId);

    return NextResponse.json(
      {
        id: job.id,
        design_id: job.designId,
        format: job.format,
        status: job.status,
        processed_count: job.processedCount,
        total_count: job.totalCount,
        error_message: job.errorMessage,
        download_url: job.downloadUrl,
        download_urls: job.downloadUrls,
        expires_at: job.expiresAt,
        is_expired: job.isExpired,
      },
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
    console.error("[GET /api/exports/[jobId]] Failed:", error);
    return NextResponse.json(
      { error: "Failed to fetch export job status." },
      { status: 500 },
    );
  }
}

/**
 * Aborts a running/pending user-owned export job (e.g. dataset removed),
 * marks it failed with a clear reason, and deletes any generated files (FR-060).
 */
export async function DELETE(
  request: Request,
  context: RouteContext<"/api/exports/[jobId]">,
) {
  const { jobId } = await context.params;
  const body = (await request.json().catch(() => null)) as {
    reason?: string;
  } | null;

  const result = await abortExportJobAction(jobId, body?.reason);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status },
    );
  }

  return NextResponse.json(
    {
      id: result.jobId,
      status: "failed",
      notification: result.notification,
    },
    { status: 200 },
  );
}
