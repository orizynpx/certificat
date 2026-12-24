import path from "node:path";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db/client";
import {
  customFonts,
  designs,
  exportJobs,
  imageAssets,
} from "@/db/schema";
import { auth, type AuthSession } from "@/lib/auth";
import {
  getCategoryDir,
  resolveStorageKey,
  STORAGE_CATEGORIES,
  type StorageCategory,
} from "@/lib/storage";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class AuthError extends Error {
  readonly statusCode: 401 | 403 | 404;

  constructor(statusCode: 401 | 403 | 404, message: string) {
    super(message);
    this.name = "AuthError";
    this.statusCode = statusCode;
  }
}

/**
 * Returns the active Better Auth session for the current request, or null.
 */
export async function getCurrentSession(): Promise<AuthSession | null> {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({
    headers: requestHeaders,
  });
  return session ?? null;
}

/**
 * Enforces an authenticated session. Throws `AuthError(401)` if unauthenticated.
 */
export async function requireAuth(): Promise<AuthSession> {
  const session = await getCurrentSession();
  if (!session?.user?.id) {
    throw new AuthError(401, "Authentication required.");
  }
  return session;
}

/**
 * Verifies that a resource belongs to the authenticated user (Principle II).
 */
export function assertOwnership(
  resourceOwnerId: string,
  authenticatedUserId: string,
): void {
  if (!authenticatedUserId || resourceOwnerId !== authenticatedUserId) {
    throw new AuthError(403, "You do not have permission to access this resource.");
  }
}

/**
 * Verifies that a local storage key (`<category>/<userId>/<filename>`) is safe
 * against directory traversal, belongs to an allowlisted storage category, and
 * is owned by `authenticatedUserId` (Principle II, T031).
 */
export function assertStorageKeyOwnership(
  storageKey: string,
  authenticatedUserId: string,
  allowedCategories?: readonly StorageCategory[],
): string {
  if (!authenticatedUserId) {
    throw new AuthError(401, "Authentication required.");
  }

  let resolvedPath: string;
  try {
    resolvedPath = resolveStorageKey(storageKey);
  } catch {
    throw new AuthError(403, "Invalid or unauthorized storage path.");
  }

  const normalized = storageKey.replaceAll("\\", "/").replace(/^\/+/, "");
  const rawParts = normalized.split("/").filter(Boolean);
  if (
    rawParts.length < 3 ||
    rawParts.some((segment) => segment === "." || segment === "..")
  ) {
    throw new AuthError(403, "Invalid or unauthorized storage path.");
  }

  const categoryPart = rawParts[0];
  if (!(categoryPart in STORAGE_CATEGORIES)) {
    throw new AuthError(403, "Invalid storage category.");
  }
  const category = categoryPart as StorageCategory;

  if (allowedCategories && !allowedCategories.includes(category)) {
    throw new AuthError(
      403,
      "You do not have permission to access this storage category.",
    );
  }

  // Verify ownership on the canonical resolved path (prevents inter-user `..` escapes)
  const categoryDir = getCategoryDir(category);
  const canonicalRelative = path.relative(categoryDir, resolvedPath);
  const canonicalParts = canonicalRelative.split(path.sep).filter(Boolean);
  if (canonicalParts.length < 2) {
    throw new AuthError(403, "Invalid or unauthorized storage path.");
  }

  assertOwnership(canonicalParts[0], authenticatedUserId);
  return resolvedPath;
}

/**
 * Loads a design only if it is owned by the authenticated user.
 */
export async function requireOwnedDesign(designId: string, userId?: string) {
  const ownerId = userId ?? (await requireAuth()).user.id;
  if (!UUID_REGEX.test(designId)) {
    throw new AuthError(404, "Design not found.");
  }

  const [design] = await db
    .select()
    .from(designs)
    .where(and(eq(designs.id, designId), eq(designs.userId, ownerId)))
    .limit(1);

  if (!design) {
    throw new AuthError(404, "Design not found.");
  }
  return design;
}

/**
 * Loads a custom font only if it is owned by the authenticated user.
 */
export async function requireOwnedCustomFont(fontId: string, userId?: string) {
  const ownerId = userId ?? (await requireAuth()).user.id;
  if (!UUID_REGEX.test(fontId)) {
    throw new AuthError(404, "Custom font not found.");
  }

  const [font] = await db
    .select()
    .from(customFonts)
    .where(and(eq(customFonts.id, fontId), eq(customFonts.userId, ownerId)))
    .limit(1);

  if (!font) {
    throw new AuthError(404, "Custom font not found.");
  }
  return font;
}

/**
 * Loads an image asset only if it is owned by the authenticated user.
 */
export async function requireOwnedImageAsset(assetId: string, userId?: string) {
  const ownerId = userId ?? (await requireAuth()).user.id;
  if (!UUID_REGEX.test(assetId)) {
    throw new AuthError(404, "Image asset not found.");
  }

  const [asset] = await db
    .select()
    .from(imageAssets)
    .where(and(eq(imageAssets.id, assetId), eq(imageAssets.userId, ownerId)))
    .limit(1);

  if (!asset) {
    throw new AuthError(404, "Image asset not found.");
  }
  return asset;
}

/**
 * Loads an export job only if it is owned by the authenticated user.
 */
export async function requireOwnedExportJob(jobId: string, userId?: string) {
  const ownerId = userId ?? (await requireAuth()).user.id;
  if (!UUID_REGEX.test(jobId)) {
    throw new AuthError(404, "Export job not found.");
  }

  const [job] = await db
    .select()
    .from(exportJobs)
    .where(and(eq(exportJobs.id, jobId), eq(exportJobs.userId, ownerId)))
    .limit(1);

  if (!job) {
    throw new AuthError(404, "Export job not found.");
  }
  return job;
}
