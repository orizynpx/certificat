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
  if (resourceOwnerId !== authenticatedUserId) {
    throw new AuthError(403, "You do not have permission to access this resource.");
  }
}

/**
 * Loads a design only if it is owned by the authenticated user.
 */
export async function requireOwnedDesign(designId: string, userId?: string) {
  const ownerId = userId ?? (await requireAuth()).user.id;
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
