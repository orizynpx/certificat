import fs from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { customFonts } from "@/db/schema";
import type {
  CustomFontByteLoader,
  CustomFontByteResult,
  CustomFontFormat,
} from "@/lib/rendering/font-loader";
import { resolveStorageKey } from "@/lib/storage";

function inferFontFormat(fileUrl: string): CustomFontFormat | null {
  const lower = fileUrl.toLowerCase();
  if (lower.endsWith(".ttf")) return "ttf";
  if (lower.endsWith(".woff2")) return "woff2";
  return null;
}

/**
 * Creates a server-side `CustomFontByteLoader` scoped strictly to `userId` (Principle II).
 * Reads exact stored `.ttf`/`.woff2` bytes from local volume storage so backend rendering
 * uses the identical font bytes served to the browser preview (Principle V).
 *
 * Caches loaded fonts per loader instance so bulk exports of thousands of rows
 * only read PostgreSQL and disk once per distinct font family.
 */
export function createUserCustomFontLoader(
  userId: string,
): CustomFontByteLoader {
  const cache = new Map<string, CustomFontByteResult | null>();

  return async (family: string) => {
    const trimmed = family.trim();
    if (!trimmed) return null;

    const cacheKey = trimmed.toLowerCase();
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey) ?? null;
    }

    // Try exact match first, then case-insensitive fallback across user's fonts
    const [exactMatch] = await db
      .select()
      .from(customFonts)
      .where(
        and(eq(customFonts.userId, userId), eq(customFonts.name, trimmed)),
      )
      .limit(1);

    let font: typeof customFonts.$inferSelect | undefined = exactMatch;

    if (!font) {
      const userFonts = await db
        .select()
        .from(customFonts)
        .where(eq(customFonts.userId, userId));
      font = userFonts.find(
        (candidate) => candidate.name.trim().toLowerCase() === cacheKey,
      );
    }

    if (!font) {
      cache.set(cacheKey, null);
      return null;
    }

    const format = inferFontFormat(font.fileUrl);
    if (!format) {
      cache.set(cacheKey, null);
      return null;
    }

    try {
      const absPath = resolveStorageKey(font.fileUrl);
      const bytes = await fs.readFile(absPath);

      const loaded: CustomFontByteResult = {
        family: font.name,
        bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        format,
        cacheKey: font.fileUrl,
      };
      cache.set(cacheKey, loaded);
      return loaded;
    } catch {
      cache.set(cacheKey, null);
      return null;
    }
  };
}
