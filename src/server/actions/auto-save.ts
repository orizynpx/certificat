"use server";

import crypto from "node:crypto";
import fs from "node:fs/promises";
import { and, asc, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import {
  designElements,
  designs,
  imageAssets,
  type DesignElementStyles,
  type DesignElementType,
} from "@/db/schema";
import { generateAndSaveDesignThumbnail } from "@/lib/rendering/thumbnail";
import {
  assertStorageKeyOwnership,
  AuthError,
  requireAuth,
} from "@/server/auth-guard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const VALID_ELEMENT_TYPES = new Set<DesignElementType>([
  "placeholder",
  "static_text",
  "image",
]);

const CONFLICT_RELOAD_MESSAGE =
  "This design has changed in another tab or session. Please reload to continue.";

export interface AutoSaveElementInput {
  id?: string;
  type: DesignElementType;
  fieldKey?: string | null;
  content?: string | null;
  posX: number;
  posY: number;
  width: number;
  height: number;
  rotation?: number;
  zIndex?: number;
  isLocked?: boolean;
  isVisible?: boolean;
  styles: DesignElementStyles;
}

export interface AutoSaveDesignInput {
  designId: string;
  /**
   * Optimistic concurrency token matching the `designs.updated_at` timestamp
   * loaded by the editor (ISO-8601 string or Date).
   */
  expectedUpdatedAt: string | Date;
  title?: string;
  elements: AutoSaveElementInput[];
}

export type AutoSaveDesignSuccess = {
  ok: true;
  status: 200;
  design: typeof designs.$inferSelect;
  elements: (typeof designElements.$inferSelect)[];
};

export type AutoSaveDesignConflict = {
  ok: false;
  status: 409;
  code: "CONFLICT";
  error: string;
  serverUpdatedAt: string;
};

export type AutoSaveDesignFailure = {
  ok: false;
  status: 400 | 401 | 403 | 404 | 500;
  code:
    | "VALIDATION_ERROR"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "INTERNAL_ERROR";
  error: string;
};

export type AutoSaveDesignResult =
  | AutoSaveDesignSuccess
  | AutoSaveDesignConflict
  | AutoSaveDesignFailure;

class OptimisticLockConflictError extends Error {
  readonly serverUpdatedAt: string;

  constructor(serverUpdatedAt: Date) {
    super(CONFLICT_RELOAD_MESSAGE);
    this.name = "OptimisticLockConflictError";
    this.serverUpdatedAt = serverUpdatedAt.toISOString();
  }
}

class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

function parseTimestamp(value: string | Date): Date {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError("A valid expectedUpdatedAt timestamp is required.");
  }
  return parsed;
}

function isUuid(value: string | undefined): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

function validateAndNormalizeElements(
  designId: string,
  elements: AutoSaveElementInput[],
  now: Date,
) {
  if (!Array.isArray(elements)) {
    throw new ValidationError("Elements payload must be an array.");
  }

  const seenIds = new Set<string>();

  return elements.map((el, index) => {
    if (!VALID_ELEMENT_TYPES.has(el.type)) {
      throw new ValidationError(`Invalid element type at index ${index}.`);
    }

    if (
      !Number.isFinite(el.posX) ||
      !Number.isFinite(el.posY) ||
      !Number.isFinite(el.width) ||
      !Number.isFinite(el.height) ||
      el.width <= 0 ||
      el.height <= 0
    ) {
      throw new ValidationError(
        `Invalid geometry for element at index ${index}. Width and height must be positive finite numbers.`,
      );
    }

    const rotation = el.rotation ?? 0;
    const zIndex = el.zIndex ?? index;
    if (!Number.isFinite(rotation) || !Number.isFinite(zIndex)) {
      throw new ValidationError(
        `Invalid rotation or zIndex for element at index ${index}.`,
      );
    }

    if (!el.styles || typeof el.styles !== "object") {
      throw new ValidationError(`Element styles at index ${index} must be an object.`);
    }

    const candidateId = isUuid(el.id) && !seenIds.has(el.id)
      ? el.id
      : crypto.randomUUID();
    seenIds.add(candidateId);

    return {
      id: candidateId,
      designId,
      type: el.type,
      fieldKey: el.type === "placeholder" ? (el.fieldKey ?? null) : null,
      content: el.type === "placeholder" ? null : (el.content ?? null),
      posX: el.posX,
      posY: el.posY,
      width: el.width,
      height: el.height,
      rotation,
      zIndex: Math.round(zIndex),
      isLocked: Boolean(el.isLocked ?? false),
      isVisible: el.isVisible ?? true,
      styles: el.styles,
      createdAt: now,
      updatedAt: now,
    };
  });
}

function safeRevalidateDashboard() {
  try {
    revalidatePath("/dashboard");
  } catch {
    // Allow running outside a Next.js request lifecycle (e.g. integration tests)
  }
}

/**
 * Core transactional auto-save routine scoped to an authenticated `userId`.
 *
 * Implements:
 * - Server-side ownership enforcement (Principle II)
 * - Row-locked optimistic concurrency check against `designs.updated_at` returning 409 Conflict (FR-019 / T019)
 * - Single-transaction batched upsert of `design_elements` + removal of deleted layers (Principle VI / FR-027 / T017)
 * - ~400px JPEG thumbnail refresh persisted to `designs.thumbnail_url` (Principle VI / FR-017 / T018)
 */
async function executeAutoSaveDesign(
  userId: string,
  input: AutoSaveDesignInput,
): Promise<AutoSaveDesignResult> {
  try {
    if (!isUuid(input.designId)) {
      throw new ValidationError("Invalid design identifier.");
    }

    const expectedDate = parseTimestamp(input.expectedUpdatedAt);

    if (input.title !== undefined && input.title.trim().length === 0) {
      throw new ValidationError("Design title cannot be empty.");
    }

    const result = await db.transaction(async (tx) => {
      // Lock the design row to serialize concurrent tab saves cleanly.
      const [existingDesign] = await tx
        .select()
        .from(designs)
        .where(and(eq(designs.id, input.designId), eq(designs.userId, userId)))
        .for("update")
        .limit(1);

      if (!existingDesign) {
        throw new AuthError(404, "Design not found.");
      }

      // Optimistic concurrency check at millisecond resolution (FR-019).
      const serverUpdatedAtMs = existingDesign.updatedAt.getTime();
      const expectedUpdatedAtMs = expectedDate.getTime();
      if (serverUpdatedAtMs !== expectedUpdatedAtMs) {
        throw new OptimisticLockConflictError(existingDesign.updatedAt);
      }

      // Guarantee strictly monotonic timestamp even for rapid back-to-back saves.
      const nextUpdatedAt = new Date(
        Math.max(Date.now(), serverUpdatedAtMs + 1),
      );

      const normalizedRows = validateAndNormalizeElements(
        existingDesign.id,
        input.elements,
        nextUpdatedAt,
      );

      // Enforce server-side ownership of any local storage image overlay keys (Principle II)
      for (const row of normalizedRows) {
        if (
          row.type === "image" &&
          row.content &&
          !row.content.startsWith("http://") &&
          !row.content.startsWith("https://") &&
          !row.content.startsWith("data:")
        ) {
          assertStorageKeyOwnership(row.content, userId, ["assets"]);
        }
      }

      const incomingIds = normalizedRows.map((row) => row.id);

      // Guard against cross-design element ID tampering (Principle II).
      if (incomingIds.length > 0) {
        const foreignElements = await tx
          .select({ id: designElements.id })
          .from(designElements)
          .where(
            and(
              inArray(designElements.id, incomingIds),
              ne(designElements.designId, existingDesign.id),
            ),
          )
          .limit(1);

        if (foreignElements.length > 0) {
          throw new AuthError(
            403,
            "You do not have permission to modify one or more element IDs.",
          );
        }
      }

      // Capture existing image-layer storage keys before updating so removed layers can be cleaned up (T023).
      const previousImageRows = await tx
        .select({ content: designElements.content })
        .from(designElements)
        .where(
          and(
            eq(designElements.designId, existingDesign.id),
            eq(designElements.type, "image"),
          ),
        );

      const previousAssetKeys = new Set(
        previousImageRows
          .map((row) => row.content?.trim() ?? "")
          .filter((key) => key.startsWith("assets/")),
      );

      const incomingAssetKeys = new Set(
        normalizedRows
          .filter((row) => row.type === "image")
          .map((row) => row.content?.trim() ?? "")
          .filter((key) => key.startsWith("assets/")),
      );

      // Remove layers that were deleted from the canvas.
      if (incomingIds.length === 0) {
        await tx
          .delete(designElements)
          .where(eq(designElements.designId, existingDesign.id));
      } else {
        await tx
          .delete(designElements)
          .where(
            and(
              eq(designElements.designId, existingDesign.id),
              notInArray(designElements.id, incomingIds),
            ),
          );

        // Single batched upsert for all design elements inside the transaction.
        await tx
          .insert(designElements)
          .values(normalizedRows)
          .onConflictDoUpdate({
            target: designElements.id,
            set: {
              type: sql`excluded.type`,
              fieldKey: sql`excluded.field_key`,
              content: sql`excluded.content`,
              posX: sql`excluded.pos_x`,
              posY: sql`excluded.pos_y`,
              width: sql`excluded.width`,
              height: sql`excluded.height`,
              rotation: sql`excluded.rotation`,
              zIndex: sql`excluded.z_index`,
              isLocked: sql`excluded.is_locked`,
              isVisible: sql`excluded.is_visible`,
              styles: sql`excluded.styles`,
              updatedAt: sql`excluded.updated_at`,
            },
            setWhere: eq(designElements.designId, existingDesign.id),
          });
      }

      // Clean up unreferenced user-owned image_assets removed from this design (FR-022 / T023).
      const removedAssetCandidates = Array.from(previousAssetKeys).filter(
        (key) => !incomingAssetKeys.has(key),
      );
      const removedAssetKeysToUnlink: string[] = [];

      if (removedAssetCandidates.length > 0) {
        const ownedRemovedAssets = await tx
          .select({ id: imageAssets.id, fileUrl: imageAssets.fileUrl })
          .from(imageAssets)
          .where(
            and(
              eq(imageAssets.userId, userId),
              inArray(imageAssets.fileUrl, removedAssetCandidates),
            ),
          );

        if (ownedRemovedAssets.length > 0) {
          const candidateUrls = ownedRemovedAssets.map((a) => a.fileUrl);

          const stillReferencedRows = await tx
            .select({ content: designElements.content })
            .from(designElements)
            .innerJoin(designs, eq(designElements.designId, designs.id))
            .where(
              and(
                eq(designs.userId, userId),
                ne(designElements.designId, existingDesign.id),
                eq(designElements.type, "image"),
                inArray(designElements.content, candidateUrls),
              ),
            );

          const stillReferencedSet = new Set(
            stillReferencedRows
              .map((row) => row.content)
              .filter((val): val is string => Boolean(val)),
          );

          const unreferencedAssets = ownedRemovedAssets.filter(
            (asset) => !stillReferencedSet.has(asset.fileUrl),
          );

          if (unreferencedAssets.length > 0) {
            await tx
              .delete(imageAssets)
              .where(
                and(
                  eq(imageAssets.userId, userId),
                  inArray(
                    imageAssets.id,
                    unreferencedAssets.map((a) => a.id),
                  ),
                ),
              );

            for (const asset of unreferencedAssets) {
              removedAssetKeysToUnlink.push(asset.fileUrl);
            }
          }
        }
      }

      // Regenerate ~400px JPEG preview thumbnail for dashboard listing (Principle VI).
      let thumbnailUrl = existingDesign.thumbnailUrl;
      try {
        const renderedThumb = await generateAndSaveDesignThumbnail({
          userId,
          designId: existingDesign.id,
          backgroundUrl: existingDesign.backgroundUrl,
          canvasWidth: existingDesign.canvasWidth,
          canvasHeight: existingDesign.canvasHeight,
          elements: normalizedRows,
        });
        thumbnailUrl = renderedThumb.thumbnailUrl;
      } catch (thumbErr) {
        console.error(
          `[autoSaveDesign] Failed to regenerate thumbnail for design ${existingDesign.id}:`,
          thumbErr,
        );
      }

      const nextTitle =
        input.title !== undefined ? input.title.trim() : existingDesign.title;

      const [updatedDesign] = await tx
        .update(designs)
        .set({
          title: nextTitle,
          thumbnailUrl,
          updatedAt: nextUpdatedAt,
          lastOpenedAt: nextUpdatedAt,
        })
        .where(
          and(eq(designs.id, existingDesign.id), eq(designs.userId, userId)),
        )
        .returning();

      const savedElements = await tx
        .select()
        .from(designElements)
        .where(eq(designElements.designId, existingDesign.id))
        .orderBy(asc(designElements.zIndex), asc(designElements.createdAt));

      return {
        design: updatedDesign,
        elements: savedElements,
        removedAssetKeysToUnlink,
      };
    });

    // Unlink unreferenced removed image asset files best-effort after transaction commit (T023).
    for (const assetKey of result.removedAssetKeysToUnlink) {
      try {
        const absPath = assertStorageKeyOwnership(assetKey, userId, ["assets"]);
        await fs.unlink(absPath);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== "ENOENT") {
          console.warn(
            `[autoSaveDesign] Could not unlink removed image asset "${assetKey}":`,
            err,
          );
        }
      }
    }

    safeRevalidateDashboard();

    return {
      ok: true,
      status: 200,
      design: result.design,
      elements: result.elements,
    };
  } catch (error) {
    if (error instanceof OptimisticLockConflictError) {
      return {
        ok: false,
        status: 409,
        code: "CONFLICT",
        error: error.message,
        serverUpdatedAt: error.serverUpdatedAt,
      };
    }

    if (error instanceof ValidationError) {
      return {
        ok: false,
        status: 400,
        code: "VALIDATION_ERROR",
        error: error.message,
      };
    }

    if (error instanceof AuthError) {
      const code =
        error.statusCode === 401
          ? "UNAUTHORIZED"
          : error.statusCode === 403
            ? "FORBIDDEN"
            : "NOT_FOUND";
      return {
        ok: false,
        status: error.statusCode,
        code,
        error: error.message,
      };
    }

    console.error("[autoSaveDesign] Unexpected save failure:", error);
    return {
      ok: false,
      status: 500,
      code: "INTERNAL_ERROR",
      error: "Failed to save design changes.",
    };
  }
}

/**
 * Authenticated Server Action for debounced editor auto-save (T017 & T019).
 */
export async function autoSaveDesignAction(
  input: AutoSaveDesignInput,
): Promise<AutoSaveDesignResult> {
  try {
    const session = await requireAuth();
    return executeAutoSaveDesign(session.user.id, input);
  } catch (error) {
    if (error instanceof AuthError) {
      const code =
        error.statusCode === 401
          ? "UNAUTHORIZED"
          : error.statusCode === 403
            ? "FORBIDDEN"
            : "NOT_FOUND";
      return {
        ok: false,
        status: error.statusCode,
        code,
        error: error.message,
      };
    }
    return {
      ok: false,
      status: 500,
      code: "INTERNAL_ERROR",
      error: "Failed to save design changes.",
    };
  }
}

/**
 * Updates `designs.last_opened_at` when an owner opens a design for editing.
 */
export async function touchDesignLastOpenedAction(designId: string) {
  const session = await requireAuth();
  if (!isUuid(designId)) {
    throw new AuthError(404, "Design not found.");
  }

  const [updated] = await db
    .update(designs)
    .set({ lastOpenedAt: new Date() })
    .where(and(eq(designs.id, designId), eq(designs.userId, session.user.id)))
    .returning();

  if (!updated) {
    throw new AuthError(404, "Design not found.");
  }

  safeRevalidateDashboard();
  return updated;
}
