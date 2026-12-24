"use server";

import fs from "node:fs/promises";
import { and, eq, inArray, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import {
  designElements,
  designs,
  exportJobs,
  imageAssets,
} from "@/db/schema";
import { resolveStorageKey } from "@/lib/storage";
import { AuthError, requireAuth } from "@/server/auth-guard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type DeleteDesignResult =
  | {
      ok: true;
      status: 204;
      deletedDesignId: string;
      removedStorageKeys: string[];
    }
  | {
      ok: false;
      status: 400 | 401 | 403 | 404 | 500;
      error: string;
    };

function safeRevalidateDashboard() {
  try {
    revalidatePath("/dashboard");
  } catch {
    // Allow running outside a Next.js request lifecycle (e.g. integration tests)
  }
}

async function unlinkStorageKeyIfExists(storageKey: string): Promise<boolean> {
  try {
    const filePath = resolveStorageKey(storageKey);
    await fs.unlink(filePath);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return false;
    }
    // Non-storage keys (e.g. external URLs) or unexpected unlink errors should not fail post-commit cleanup
    console.warn(
      `[deleteDesign] Could not remove storage key "${storageKey}":`,
      error,
    );
    return false;
  }
}

/**
 * Core permanent design deletion scoped to an authenticated `userId`.
 *
 * Implements FR-016 and FR-060:
 * - Verifies design ownership server-side (Principle II).
 * - Aborts any active (`pending` / `processing`) linked export jobs before deletion.
 * - Cascade-deletes `design_elements` and `export_jobs` via the design FK constraints.
 * - Removes orphaned user-owned `image_assets` referenced exclusively by this design
 *   (preserving reusable assets still referenced by other designs per FR-021).
 * - Deletes associated local storage files (background, thumbnail, export archives,
 *   and orphaned image overlay files) after the DB transaction commits.
 */
async function executeDeleteDesign(
  userId: string,
  designId: string,
): Promise<DeleteDesignResult> {
  if (!UUID_REGEX.test(designId)) {
    return {
      ok: false,
      status: 400,
      error: "Invalid design identifier.",
    };
  }

  try {
    const storageKeysToRemove = await db.transaction(async (tx) => {
      const [design] = await tx
        .select()
        .from(designs)
        .where(and(eq(designs.id, designId), eq(designs.userId, userId)))
        .for("update")
        .limit(1);

      if (!design) {
        throw new AuthError(404, "Design not found.");
      }

      const keys = new Set<string>();
      if (design.backgroundUrl) {
        keys.add(design.backgroundUrl);
      }
      if (design.thumbnailUrl) {
        keys.add(design.thumbnailUrl);
      }

      // Collect linked export jobs and abort any active ones before cascade delete (FR-060).
      const linkedJobs = await tx
        .select({
          id: exportJobs.id,
          status: exportJobs.status,
          archiveUrl: exportJobs.archiveUrl,
        })
        .from(exportJobs)
        .where(
          and(
            eq(exportJobs.designId, design.id),
            eq(exportJobs.userId, userId),
          ),
        );

      const activeJobIds = linkedJobs
        .filter((j) => j.status === "pending" || j.status === "processing")
        .map((j) => j.id);

      if (activeJobIds.length > 0) {
        await tx
          .update(exportJobs)
          .set({
            status: "failed",
            errorMessage: "Export aborted because the design was deleted.",
            updatedAt: new Date(),
          })
          .where(inArray(exportJobs.id, activeJobIds));
      }

      for (const job of linkedJobs) {
        if (job.archiveUrl) {
          keys.add(job.archiveUrl);
        }
      }

      // Identify user-owned image_assets referenced only by this design.
      const imageElements = await tx
        .select({ content: designElements.content })
        .from(designElements)
        .where(
          and(
            eq(designElements.designId, design.id),
            eq(designElements.type, "image"),
          ),
        );

      const referencedAssetUrls = Array.from(
        new Set(
          imageElements
            .map((el) => el.content)
            .filter((val): val is string => Boolean(val)),
        ),
      );

      if (referencedAssetUrls.length > 0) {
        const ownedAssets = await tx
          .select({ id: imageAssets.id, fileUrl: imageAssets.fileUrl })
          .from(imageAssets)
          .where(
            and(
              eq(imageAssets.userId, userId),
              inArray(imageAssets.fileUrl, referencedAssetUrls),
            ),
          );

        if (ownedAssets.length > 0) {
          const ownedUrls = ownedAssets.map((a) => a.fileUrl);

          // Preserve assets still reused by any other design owned by this user (FR-021).
          const sharedUsages = await tx
            .select({ content: designElements.content })
            .from(designElements)
            .innerJoin(designs, eq(designElements.designId, designs.id))
            .where(
              and(
                eq(designs.userId, userId),
                ne(designElements.designId, design.id),
                eq(designElements.type, "image"),
                inArray(designElements.content, ownedUrls),
              ),
            );

          const sharedUrlSet = new Set(
            sharedUsages
              .map((row) => row.content)
              .filter((val): val is string => Boolean(val)),
          );

          const orphanedAssets = ownedAssets.filter(
            (asset) => !sharedUrlSet.has(asset.fileUrl),
          );

          if (orphanedAssets.length > 0) {
            await tx
              .delete(imageAssets)
              .where(
                and(
                  eq(imageAssets.userId, userId),
                  inArray(
                    imageAssets.id,
                    orphanedAssets.map((a) => a.id),
                  ),
                ),
              );

            for (const asset of orphanedAssets) {
              keys.add(asset.fileUrl);
            }
          }
        }
      }

      // Delete the design row; PostgreSQL ON DELETE CASCADE removes design_elements & export_jobs.
      await tx
        .delete(designs)
        .where(and(eq(designs.id, design.id), eq(designs.userId, userId)));

      return Array.from(keys);
    });

    // Clean up local storage files after the DB transaction commits.
    const removedStorageKeys: string[] = [];
    for (const key of storageKeysToRemove) {
      const removed = await unlinkStorageKeyIfExists(key);
      if (removed) {
        removedStorageKeys.push(key);
      }
    }

    safeRevalidateDashboard();

    return {
      ok: true,
      status: 204,
      deletedDesignId: designId,
      removedStorageKeys,
    };
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        ok: false,
        status: error.statusCode,
        error: error.message,
      };
    }

    console.error("[deleteDesign] Failed to delete design:", error);
    return {
      ok: false,
      status: 500,
      error: "Failed to delete design.",
    };
  }
}

/**
 * Authenticated Server Action for permanently deleting a design (T020).
 */
export async function deleteDesignAction(
  designId: string,
): Promise<DeleteDesignResult> {
  try {
    const session = await requireAuth();
    return executeDeleteDesign(session.user.id, designId);
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        ok: false,
        status: error.statusCode,
        error: error.message,
      };
    }
    return {
      ok: false,
      status: 500,
      error: "Failed to delete design.",
    };
  }
}
