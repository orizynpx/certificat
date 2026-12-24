"use server";

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { customFonts } from "@/db/schema";
import {
  ALLOWED_FONT_EXTENSIONS,
  validateFontBuffer,
  type CustomFontFormat,
} from "@/lib/rendering/font-loader";
import {
  initStorage,
  resolveStorageKey,
  resolveStoragePath,
  toStorageKey,
} from "@/lib/storage";
import {
  AuthError,
  requireAuth,
  requireOwnedCustomFont,
} from "@/server/auth-guard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type UploadCustomFontResult =
  | {
      ok: true;
      status: 201;
      font: typeof customFonts.$inferSelect;
    }
  | {
      ok: false;
      status: 400 | 401 | 500;
      error: string;
    };

export type DeleteCustomFontResult =
  | {
      ok: true;
      status: 204;
      deletedFontId: string;
    }
  | {
      ok: false;
      status: 400 | 401 | 403 | 404 | 500;
      error: string;
    };

function extractExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot >= 0 ? filename.slice(dot).toLowerCase() : "";
}

function defaultFontDisplayName(filename: string): string {
  const dot = filename.lastIndexOf(".");
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const cleaned = stem.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || "Custom Font";
}

/**
 * Authenticated Server Action for uploading a `.ttf` or `.woff2` custom font (T025, FR-041–FR-042).
 * Persists metadata in `custom_fonts` (`id`, `user_id`, `name`, `file_url`) and stores
 * the raw font bytes in the `fonts` category of the local Docker Named Volume.
 */
export async function uploadCustomFontAction(
  formData: FormData,
): Promise<UploadCustomFontResult> {
  try {
    const session = await requireAuth();
    const rawFile = formData.get("font") ?? formData.get("file");
    const rawName = formData.get("name");

    if (!(rawFile instanceof File)) {
      return {
        ok: false,
        status: 400,
        error: "A .ttf or .woff2 font file is required.",
      };
    }

    const ext = extractExtension(rawFile.name ?? "");
    if (!ALLOWED_FONT_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        status: 400,
        error: "Unsupported font format. Please upload a .ttf or .woff2 file.",
      };
    }

    const expectedFormat: CustomFontFormat = ext === ".woff2" ? "woff2" : "ttf";
    const arrayBuf = await rawFile.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);

    const validation = validateFontBuffer(bytes, expectedFormat);
    if (!validation.valid) {
      return {
        ok: false,
        status: 400,
        error:
          validation.error ??
          "Invalid font file. Upload a valid .ttf or .woff2 file.",
      };
    }

    const fontName =
      typeof rawName === "string" && rawName.trim().length > 0
        ? rawName.trim().slice(0, 100)
        : defaultFontDisplayName(rawFile.name ?? "");

    const storedFilename = `${crypto.randomUUID()}${ext}`;
    await initStorage();
    const destPath = resolveStoragePath(
      "fonts",
      session.user.id,
      storedFilename,
    );
    await fs.mkdir(path.dirname(destPath), { recursive: true });

    const tempPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tempPath, Buffer.from(bytes));
    await fs.rename(tempPath, destPath);

    const fileUrl = toStorageKey("fonts", session.user.id, storedFilename);

    const [created] = await db
      .insert(customFonts)
      .values({
        userId: session.user.id,
        name: fontName,
        fileUrl,
      })
      .returning();

    return {
      ok: true,
      status: 201,
      font: created,
    };
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        ok: false,
        status: 401,
        error: error.message,
      };
    }
    console.error("[uploadCustomFontAction] Failed to upload font:", error);
    return {
      ok: false,
      status: 500,
      error: "Failed to upload custom font.",
    };
  }
}

/**
 * Lists all custom fonts owned by the authenticated user (Principle II).
 */
export async function listCustomFontsAction() {
  const session = await requireAuth();
  return db
    .select()
    .from(customFonts)
    .where(eq(customFonts.userId, session.user.id))
    .orderBy(desc(customFonts.createdAt));
}

/**
 * Permanently deletes a user-owned custom font record and its stored font file.
 */
export async function deleteCustomFontAction(
  fontId: string,
): Promise<DeleteCustomFontResult> {
  if (!UUID_REGEX.test(fontId)) {
    return {
      ok: false,
      status: 400,
      error: "Invalid font identifier.",
    };
  }

  try {
    const session = await requireAuth();
    const font = await requireOwnedCustomFont(fontId, session.user.id);

    await db
      .delete(customFonts)
      .where(
        and(eq(customFonts.id, font.id), eq(customFonts.userId, session.user.id)),
      );

    try {
      const absPath = resolveStorageKey(font.fileUrl);
      await fs.unlink(absPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") {
        console.warn(
          `[deleteCustomFontAction] Could not remove font file "${font.fileUrl}":`,
          err,
        );
      }
    }

    return {
      ok: true,
      status: 204,
      deletedFontId: font.id,
    };
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        ok: false,
        status: error.statusCode,
        error: error.message,
      };
    }
    console.error("[deleteCustomFontAction] Failed to delete font:", error);
    return {
      ok: false,
      status: 500,
      error: "Failed to delete custom font.",
    };
  }
}
