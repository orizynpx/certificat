import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { db } from "@/db/client";
import { imageAssets } from "@/db/schema";
import { validateImageUpload } from "@/lib/images/validate";
import {
  initStorage,
  resolveStoragePath,
  toStorageKey,
} from "@/lib/storage";
import {
  AuthError,
  requireAuth,
  requireOwnedDesign,
} from "@/server/auth-guard";

function toStorageUrl(storageKey: string): string {
  const encoded = storageKey
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
  return `/api/storage/${encoded}`;
}

/**
 * Design-scoped private image upload for image layers (`POST /api/designs/{id}/image-assets`).
 * Per `specs/002-editor-revamp/contracts/image-assets-api.md` (T022):
 * - Enforces authentication and design ownership (`requireAuth` + `requireOwnedDesign`).
 * - Validates PNG/JPEG/WebP bytes, MIME, extension, size limit, and `sharp` decoding.
 * - Writes under `assets/<userId>/<uuid>.<ext>` and inserts an `image_assets` row.
 * - Cleans up partial files on any failure; deliberately exposes no list/library GET route.
 */
export async function POST(
  request: Request,
  context: RouteContext<"/api/designs/[id]/image-assets">,
) {
  let writtenFilePath: string | null = null;

  try {
    const session = await requireAuth();
    const { id: designId } = await context.params;
    await requireOwnedDesign(designId, session.user.id);

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "An image file is required in the 'file' form field." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const validation = await validateImageUpload({
      bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
      declaredMime: file.type,
      fileName: file.name,
      size: file.size,
      decodeImage: async (bytes) => {
        const meta = await sharp(Buffer.from(bytes)).metadata();
        return {
          width: meta.width,
          height: meta.height,
          format: meta.format,
        };
      },
    });

    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.error },
        { status: validation.status },
      );
    }

    const storedName = `${crypto.randomUUID()}${validation.extension}`;
    await initStorage();
    const destPath = resolveStoragePath("assets", session.user.id, storedName);
    await fs.mkdir(path.dirname(destPath), { recursive: true });
    await fs.writeFile(destPath, buffer);
    writtenFilePath = destPath;

    const fileUrl = toStorageKey("assets", session.user.id, storedName);

    const [asset] = await db
      .insert(imageAssets)
      .values({
        userId: session.user.id,
        fileUrl,
      })
      .returning();

    // Persisted cleanly — do not unlink on normal return
    writtenFilePath = null;

    return NextResponse.json(
      {
        asset: {
          id: asset.id,
          fileUrl: asset.fileUrl,
          storageUrl: toStorageUrl(asset.fileUrl),
          width: validation.width,
          height: validation.height,
          mimeType: validation.mimeType,
          originalName: file.name?.trim() || storedName,
          sizeBytes: validation.sizeBytes,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (writtenFilePath) {
      await fs.unlink(writtenFilePath).catch(() => undefined);
    }

    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    console.error("[POST /api/designs/[id]/image-assets] Upload failed:", error);
    return NextResponse.json(
      { error: "Failed to upload image layer." },
      { status: 500 },
    );
  }
}
