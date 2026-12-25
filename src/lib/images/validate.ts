/**
 * Image layer upload validation helpers per `specs/002-editor-revamp/data-model.md`
 * and `specs/002-editor-revamp/contracts/image-assets-api.md` (T021).
 *
 * Pure isomorphic module (safe in both browser pre-checks and Node.js route handlers).
 * Enforces:
 * - PNG, JPEG, or WebP only
 * - Agreement across declared MIME type, file extension, and binary signature
 * - Non-empty buffer and configurable max size (`MAX_IMAGE_LAYER_BYTES`, default 15 MiB)
 * - Decodable positive dimensions via caller-supplied image decoder (e.g. `sharp`)
 */

export type SupportedImageFormat = "png" | "jpeg" | "webp";

export const DEFAULT_MAX_IMAGE_LAYER_BYTES = 15 * 1024 * 1024; // 15 MiB

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export const ALLOWED_IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
]);

const FORMAT_META: Record<
  SupportedImageFormat,
  { mimeType: string; extension: string; allowedExtensions: ReadonlySet<string> }
> = {
  png: {
    mimeType: "image/png",
    extension: ".png",
    allowedExtensions: new Set([".png"]),
  },
  jpeg: {
    mimeType: "image/jpeg",
    extension: ".jpg",
    allowedExtensions: new Set([".jpg", ".jpeg"]),
  },
  webp: {
    mimeType: "image/webp",
    extension: ".webp",
    allowedExtensions: new Set([".webp"]),
  },
};

export interface ImageDimensionDecoderResult {
  width?: number;
  height?: number;
  format?: string;
}

export type ImageDimensionDecoder = (
  bytes: Uint8Array,
) => Promise<ImageDimensionDecoderResult>;

export interface ValidateImageUploadInput {
  bytes: Uint8Array;
  declaredMime?: string;
  fileName?: string;
  size?: number;
  maxBytes?: number;
  decodeImage?: ImageDimensionDecoder;
}

export type ValidateImageUploadResult =
  | {
      ok: true;
      format: SupportedImageFormat;
      mimeType: string;
      extension: string;
      width: number;
      height: number;
      sizeBytes: number;
    }
  | {
      ok: false;
      status: 400 | 413;
      error: string;
    };

export type PrecheckImageFileResult =
  | { ok: true }
  | { ok: false; status: 400 | 413; error: string };

export function getMaxImageLayerBytes(): number {
  const raw =
    typeof process !== "undefined"
      ? process.env?.MAX_IMAGE_LAYER_BYTES?.trim()
      : undefined;
  if (!raw) return DEFAULT_MAX_IMAGE_LAYER_BYTES;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_MAX_IMAGE_LAYER_BYTES;
  }
  return parsed;
}

function formatLimitLabel(maxBytes: number): string {
  const mib = maxBytes / (1024 * 1024);
  if (Number.isInteger(mib)) {
    return `${mib} MiB`;
  }
  return `${mib.toFixed(1)} MiB`;
}

function extractExtension(fileName: string | undefined): string {
  const trimmed = fileName?.trim() ?? "";
  const dot = trimmed.lastIndexOf(".");
  return dot >= 0 ? trimmed.slice(dot).toLowerCase() : "";
}

function formatForMime(mime: string): SupportedImageFormat | null {
  switch (mime.toLowerCase().trim()) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpeg";
    case "image/webp":
      return "webp";
    default:
      return null;
  }
}

function formatForExtension(ext: string): SupportedImageFormat | null {
  switch (ext.toLowerCase()) {
    case ".png":
      return "png";
    case ".jpg":
    case ".jpeg":
      return "jpeg";
    case ".webp":
      return "webp";
    default:
      return null;
  }
}

/**
 * Inspects leading binary magic bytes for PNG, JPEG, or WebP.
 */
export function detectImageSignature(
  bytes: Uint8Array,
): SupportedImageFormat | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }

  // JPEG: FF D8 FF
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "jpeg";
  }

  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }

  return null;
}

/**
 * Fast client-side pre-check for immediate feedback (< 1s) before uploading.
 */
export function precheckImageFile(
  file: { name: string; type: string; size: number },
  maxBytes = DEFAULT_MAX_IMAGE_LAYER_BYTES,
): PrecheckImageFileResult {
  const label = file.name ? `"${file.name}"` : "Selected file";

  if (file.size <= 0) {
    return {
      ok: false,
      status: 400,
      error: `${label} is empty. Choose a valid PNG, JPEG, or WebP image.`,
    };
  }

  if (file.size > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `${label} exceeds the ${formatLimitLabel(maxBytes)} limit.`,
    };
  }

  const ext = extractExtension(file.name);
  const extFormat = ext ? formatForExtension(ext) : null;
  const mimeFormat = file.type ? formatForMime(file.type) : null;

  if (file.type && !mimeFormat) {
    return {
      ok: false,
      status: 400,
      error: `${label} is not a supported image type. Upload a PNG, JPEG, or WebP file.`,
    };
  }

  if (ext && !extFormat) {
    return {
      ok: false,
      status: 400,
      error: `${label} has an unsupported file extension. Upload a PNG, JPEG, or WebP file.`,
    };
  }

  if (!extFormat && !mimeFormat) {
    return {
      ok: false,
      status: 400,
      error: `${label} is not a supported image. Upload a PNG, JPEG, or WebP file.`,
    };
  }

  if (extFormat && mimeFormat && extFormat !== mimeFormat) {
    return {
      ok: false,
      status: 400,
      error: `${label} extension (${ext}) does not match its declared type (${file.type}).`,
    };
  }

  return { ok: true };
}

/**
 * Authoritative image upload validation enforcing byte signature, MIME, extension,
 * size limit, and decodable image dimensions.
 */
export async function validateImageUpload(
  input: ValidateImageUploadInput,
): Promise<ValidateImageUploadResult> {
  const maxBytes = input.maxBytes ?? getMaxImageLayerBytes();
  const sizeBytes = input.size ?? input.bytes.byteLength;

  if (sizeBytes <= 0 || input.bytes.byteLength <= 0) {
    return {
      ok: false,
      status: 400,
      error: "Image file is empty. Upload a valid PNG, JPEG, or WebP image.",
    };
  }

  if (sizeBytes > maxBytes || input.bytes.byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Image exceeds the ${formatLimitLabel(maxBytes)} limit.`,
    };
  }

  const signatureFormat = detectImageSignature(input.bytes);
  if (!signatureFormat) {
    return {
      ok: false,
      status: 400,
      error:
        "Unsupported or unreadable image bytes. Upload a valid PNG, JPEG, or WebP image.",
    };
  }

  const ext = extractExtension(input.fileName);
  const extFormat = ext ? formatForExtension(ext) : null;
  if (ext && !extFormat) {
    return {
      ok: false,
      status: 400,
      error:
        "Unsupported image extension. Upload a PNG, JPEG, or WebP image.",
    };
  }

  const declaredMime = input.declaredMime?.trim() ?? "";
  const mimeFormat = declaredMime ? formatForMime(declaredMime) : null;
  if (declaredMime && !mimeFormat) {
    return {
      ok: false,
      status: 400,
      error:
        "Unsupported image MIME type. Upload a PNG, JPEG, or WebP image.",
    };
  }

  if (extFormat && extFormat !== signatureFormat) {
    return {
      ok: false,
      status: 400,
      error: `Image file extension (${ext}) does not match the actual ${signatureFormat.toUpperCase()} file contents.`,
    };
  }

  if (mimeFormat && mimeFormat !== signatureFormat) {
    return {
      ok: false,
      status: 400,
      error: `Declared MIME type (${declaredMime}) does not match the actual ${signatureFormat.toUpperCase()} file contents.`,
    };
  }

  let width = 0;
  let height = 0;

  if (input.decodeImage) {
    try {
      const meta = await input.decodeImage(input.bytes);
      const decodedFormat = meta.format?.toLowerCase();
      if (
        decodedFormat &&
        ((signatureFormat === "png" && decodedFormat !== "png") ||
          (signatureFormat === "jpeg" &&
            decodedFormat !== "jpeg" &&
            decodedFormat !== "jpg") ||
          (signatureFormat === "webp" && decodedFormat !== "webp"))
      ) {
        return {
          ok: false,
          status: 400,
          error: "Image contents could not be verified as the declared format.",
        };
      }

      if (
        !meta.width ||
        !meta.height ||
        meta.width <= 0 ||
        meta.height <= 0 ||
        !Number.isFinite(meta.width) ||
        !Number.isFinite(meta.height)
      ) {
        return {
          ok: false,
          status: 400,
          error: "Could not read valid pixel dimensions from the image.",
        };
      }

      width = Math.round(meta.width);
      height = Math.round(meta.height);
    } catch {
      return {
        ok: false,
        status: 400,
        error:
          "Image file is corrupt or unreadable. Upload a valid PNG, JPEG, or WebP image.",
      };
    }
  }

  const formatMeta = FORMAT_META[signatureFormat];
  return {
    ok: true,
    format: signatureFormat,
    mimeType: formatMeta.mimeType,
    extension: formatMeta.extension,
    width,
    height,
    sizeBytes: input.bytes.byteLength,
  };
}
