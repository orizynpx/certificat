"use server";

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { designElements, designs, imageAssets } from "@/db/schema";
import {
  initStorage,
  resolveStoragePath,
  toStorageKey,
} from "@/lib/storage";
import {
  assertStorageKeyOwnership,
  requireAuth,
  requireOwnedDesign,
} from "@/server/auth-guard";

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function extensionForMime(mimeType: string): string {
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/jpeg") return ".jpg";
  if (mimeType === "image/webp") return ".webp";
  return "";
}

export interface CreateDesignInput {
  title?: string;
  backgroundUrl: string;
  canvasWidth: number;
  canvasHeight: number;
}

/**
 * Creates a new design record owned by the authenticated user.
 */
export async function createDesignAction(input: CreateDesignInput) {
  const session = await requireAuth();
  const title = input.title?.trim() || "Untitled Design";

  if (input.canvasWidth <= 0 || input.canvasHeight <= 0) {
    throw new Error("Canvas dimensions must be positive integers.");
  }

  // Enforce storage key ownership so a user cannot bind another user's background (Principle II)
  assertStorageKeyOwnership(input.backgroundUrl, session.user.id, [
    "backgrounds",
  ]);

  const now = new Date();
  const [created] = await db
    .insert(designs)
    .values({
      userId: session.user.id,
      title,
      backgroundUrl: input.backgroundUrl,
      canvasWidth: Math.round(input.canvasWidth),
      canvasHeight: Math.round(input.canvasHeight),
      updatedAt: now,
      lastOpenedAt: now,
      createdAt: now,
    })
    .returning();

  return created;
}

/**
 * Loads a design and its ordered elements, enforcing server-side ownership.
 */
export async function getDesignWithElementsAction(designId: string) {
  const design = await requireOwnedDesign(designId);
  const elements = await db
    .select()
    .from(designElements)
    .where(eq(designElements.designId, design.id))
    .orderBy(asc(designElements.zIndex), asc(designElements.createdAt));

  return { design, elements };
}

/**
 * Updates the title of a user-owned design.
 */
export async function updateDesignTitleAction(designId: string, title: string) {
  const design = await requireOwnedDesign(designId);
  const cleaned = title.trim();
  if (!cleaned) {
    throw new Error("Design title cannot be empty.");
  }

  const [updated] = await db
    .update(designs)
    .set({
      title: cleaned,
      updatedAt: new Date(),
    })
    .where(and(eq(designs.id, design.id), eq(designs.userId, design.userId)))
    .returning();

  return updated;
}

/**
 * Uploads a reusable static image overlay asset for the authenticated user.
 */
export async function uploadImageAssetAction(formData: FormData) {
  const session = await requireAuth();
  const file = formData.get("file");

  if (!(file instanceof File)) {
    throw new Error("An image file is required.");
  }

  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    throw new Error("Unsupported image format. Upload a PNG, JPEG, or WebP file.");
  }

  const ext = extensionForMime(file.type);
  const filename = `${crypto.randomUUID()}${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  await initStorage();
  const destPath = resolveStoragePath("assets", session.user.id, filename);
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.writeFile(destPath, buffer);

  const fileUrl = toStorageKey("assets", session.user.id, filename);

  const [asset] = await db
    .insert(imageAssets)
    .values({
      userId: session.user.id,
      fileUrl,
    })
    .returning();

  return asset;
}

/**
 * Lists all image overlay assets owned by the authenticated user.
 */
export async function listImageAssetsAction() {
  const session = await requireAuth();
  return db
    .select()
    .from(imageAssets)
    .where(eq(imageAssets.userId, session.user.id))
    .orderBy(desc(imageAssets.createdAt));
}
