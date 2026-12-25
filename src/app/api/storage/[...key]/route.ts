import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  assertStorageKeyOwnership,
  AuthError,
  requireAuth,
} from "@/server/auth-guard";

const ALLOWED_STORAGE_CATEGORIES = [
  "backgrounds",
  "thumbnails",
  "fonts",
  "assets",
] as const;

const MIME_TYPES_BY_EXTENSION: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/**
 * Serves user-owned stored assets (backgrounds, thumbnails, fonts, image overlays)
 * after enforcing authentication, category allowlisting, and ownership checks.
 */
export async function GET(
  _request: Request,
  context: RouteContext<"/api/storage/[...key]">,
) {
  try {
    const session = await requireAuth();
    const { key } = await context.params;
    const segments = Array.isArray(key) ? key : [key];
    const storageKey = segments.join("/");

    const absolutePath = assertStorageKeyOwnership(
      storageKey,
      session.user.id,
      ALLOWED_STORAGE_CATEGORIES,
    );
    const bytes = await fs.readFile(absolutePath);
    const extension = path.extname(absolutePath).toLowerCase();
    const contentType =
      MIME_TYPES_BY_EXTENSION[extension] ?? "application/octet-stream";

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, max-age=0, must-revalidate",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return NextResponse.json(
        { error: "Stored file not found." },
        { status: 404 },
      );
    }
    console.error("[GET /api/storage/[...key]] Failed:", error);
    return NextResponse.json(
      { error: "Failed to load stored file." },
      { status: 500 },
    );
  }
}
