import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import {
  assertStorageKeyOwnership,
  AuthError,
  requireOwnedExportJob,
} from "@/server/auth-guard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Downloads the generated ZIP archive for a completed, non-expired user-owned export job.
 * Contract: `GET /api/exports/{jobId}/download` -> 200 `application/zip` or 410 Gone if expired.
 */
export async function GET(
  _request: Request,
  context: RouteContext<"/api/exports/[jobId]/download">,
) {
  try {
    const { jobId } = await context.params;
    if (!UUID_REGEX.test(jobId)) {
      return NextResponse.json(
        { error: "Export job not found." },
        { status: 404 },
      );
    }

    const job = await requireOwnedExportJob(jobId);

    if (job.expiresAt.getTime() <= Date.now()) {
      return NextResponse.json(
        {
          error:
            "This export archive has expired and is no longer available for download.",
        },
        { status: 410 },
      );
    }

    if (job.status !== "completed" || !job.archiveUrl) {
      return NextResponse.json(
        {
          error:
            job.status === "failed"
              ? (job.errorMessage ?? "This export job failed.")
              : "This export archive is not ready yet.",
        },
        { status: 409 },
      );
    }

    let archiveBytes: Buffer;
    try {
      const archivePath = assertStorageKeyOwnership(
        job.archiveUrl,
        job.userId,
        ["exports"],
      );
      archiveBytes = await fs.readFile(archivePath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") {
        return NextResponse.json(
          { error: "Export archive file is no longer available." },
          { status: 410 },
        );
      }
      throw err;
    }

    return new NextResponse(new Uint8Array(archiveBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="certificat-export-${job.id}.zip"`,
        "Content-Length": String(archiveBytes.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("[GET /api/exports/[jobId]/download] Failed:", error);
    return NextResponse.json(
      { error: "Failed to download export archive." },
      { status: 500 },
    );
  }
}
