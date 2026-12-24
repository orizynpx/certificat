import fs from "node:fs/promises";
import path from "node:path";

/**
 * Local Docker Named Volume (`certificat_storage`) storage utility.
 *
 * Manages structured subdirectories for all binary assets per
 * `specs/001-certificate-design-export/research.md`:
 * - `backgrounds`: uploaded PNG/JPEG template backgrounds
 * - `thumbnails`: ~400px JPEG design preview thumbnails
 * - `fonts`: user-uploaded `.ttf` / `.woff2` custom fonts
 * - `assets`: user-uploaded static image overlays
 * - `exports`: temporary bulk export ZIP archives (cleaned up on expiry)
 */

export const STORAGE_CATEGORIES = {
  backgrounds: "backgrounds",
  thumbnails: "thumbnails",
  fonts: "fonts",
  assets: "assets",
  exports: "exports",
} as const;

export type StorageCategory = keyof typeof STORAGE_CATEGORIES;

export type StoragePaths = {
  root: string;
} & Record<StorageCategory, string>;

const DEFAULT_STORAGE_ROOT = path.join(process.cwd(), "storage");

/**
 * Resolves the root directory for local persistent storage.
 * Uses `STORAGE_ROOT` when configured (e.g. `/var/lib/certificat/storage`
 * mounted from the `certificat_storage` Docker Named Volume) and falls back
 * to `<workspace>/storage` for local development.
 */
export function getStorageRoot(): string {
  const configured = process.env.STORAGE_ROOT?.trim();
  return path.resolve(configured || DEFAULT_STORAGE_ROOT);
}

/**
 * Returns the absolute directory path for a given storage category.
 */
export function getCategoryDir(category: StorageCategory): string {
  return path.resolve(getStorageRoot(), STORAGE_CATEGORIES[category]);
}

/**
 * Ensures the storage root and all required category subdirectories exist.
 * Safe to call repeatedly at startup or before writing files.
 */
export async function initStorage(): Promise<StoragePaths> {
  const root = getStorageRoot();
  await fs.mkdir(root, { recursive: true });

  const entries = await Promise.all(
    (Object.keys(STORAGE_CATEGORIES) as StorageCategory[]).map(
      async (category) => {
        const dir = getCategoryDir(category);
        await fs.mkdir(dir, { recursive: true });
        return [category, dir] as const;
      },
    ),
  );

  const categoryPaths = Object.fromEntries(entries) as Record<
    StorageCategory,
    string
  >;

  return {
    root,
    ...categoryPaths,
  };
}

/**
 * Securely resolves a file path inside a storage category directory.
 * Rejects empty segments, null bytes, absolute path injection, and
 * directory traversal attempts (`..`) that escape the category root.
 */
export function resolveStoragePath(
  category: StorageCategory,
  ...segments: string[]
): string {
  if (segments.length === 0) {
    throw new Error("At least one path segment is required.");
  }

  for (const segment of segments) {
    if (!segment || segment.trim().length === 0) {
      throw new Error("Storage path segments must be non-empty.");
    }
    if (segment.includes("\0")) {
      throw new Error("Storage path segments must not contain null bytes.");
    }
  }

  const categoryDir = getCategoryDir(category);
  const resolved = path.resolve(categoryDir, ...segments);
  const relative = path.relative(categoryDir, resolved);

  if (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      `Invalid storage path: attempted directory traversal outside "${category}".`,
    );
  }

  return resolved;
}

/**
 * Builds a normalized POSIX-style relative storage key (e.g. `backgrounds/u1/bg.png`)
 * after validating the path against directory traversal.
 */
export function toStorageKey(
  category: StorageCategory,
  ...segments: string[]
): string {
  const resolved = resolveStoragePath(category, ...segments);
  const relative = path.relative(getCategoryDir(category), resolved);
  const posixRelative = relative.split(path.sep).join("/");
  return `${STORAGE_CATEGORIES[category]}/${posixRelative}`;
}

/**
 * Resolves a stored relative key (e.g. `backgrounds/u1/bg.png`) back to an
 * absolute filesystem path, enforcing category allowlisting and traversal checks.
 */
export function resolveStorageKey(storageKey: string): string {
  const normalized = storageKey.replaceAll("\\", "/").replace(/^\/+/, "");
  const slashIndex = normalized.indexOf("/");
  if (slashIndex <= 0) {
    throw new Error(`Invalid storage key: "${storageKey}".`);
  }

  const categoryPart = normalized.slice(0, slashIndex);
  const rest = normalized.slice(slashIndex + 1);

  if (!(categoryPart in STORAGE_CATEGORIES)) {
    throw new Error(`Unknown storage category: "${categoryPart}".`);
  }

  return resolveStoragePath(categoryPart as StorageCategory, rest);
}
