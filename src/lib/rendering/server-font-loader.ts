import fs from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { customFonts } from "@/db/schema";
import type {
  CustomFontByteLoader,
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
 */
export function createUserCustomFontLoader(
  userId: string,
): CustomFontByteLoader {
  return async (family: string) => {
    const trimmed = family.trim();
    if (!trimmed) return null;

    const [font] = await db
      .select()
      .from(customFonts)
      .where(
        and(eq(customFonts.userId, userId), eq(customFonts.name, trimmed)),
      )
      .limit(1);

    if (!font) {
      return null;
    }

    const format = inferFontFormat(font.fileUrl);
    if (!format) {
      return null;
    }

    const absPath = resolveStorageKey(font.fileUrl);
    const bytes = await fs.readFile(absPath);

    return {
      family: font.name,
      bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      format,
      cacheKey: font.fileUrl,
    };
  };
}
