import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { db } from "@/db/client";
import { designs } from "@/db/schema";
import { generateAndSaveDesignThumbnail } from "@/lib/rendering/thumbnail";
import {
  initStorage,
  resolveStoragePath,
  toStorageKey,
} from "@/lib/storage";
import { AuthError, requireAuth } from "@/server/auth-guard";

function toStorageApiUrl(storageKey: string): string {
  const encoded = storageKey
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
  return `/api/storage/${encoded}`;
}

const ALLOWED_BACKGROUND_MIMES = new Set(["image/png", "image/jpeg"]);

function isPngOrJpegBuffer(buffer: Buffer): "png" | "jpeg" | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "png";
  }
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "jpeg";
  }
  return null;
}

export async function GET() {
  try {
    const session = await requireAuth();
    const userDesigns = await db
      .select()
      .from(designs)
      .where(eq(designs.userId, session.user.id))
      .orderBy(desc(designs.lastOpenedAt));

    return NextResponse.json({ designs: userDesigns });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    return NextResponse.json(
      { error: "Failed to list designs." },
      { status: 500 },
    );
  }
}

/**
 * Creates a new design from an uploaded PNG or JPEG background template (FR-010–FR-012).
 * Extracts intrinsic pixel dimensions so all canvas coordinates remain pixel-accurate.
 */
export async function POST(request: Request) {
  try {
    const session = await requireAuth();
    const formData = await request.formData();
    const background = formData.get("background");
    const rawTitle = formData.get("title");
    const title =
      typeof rawTitle === "string" && rawTitle.trim().length > 0
        ? rawTitle.trim()
        : "Untitled Design";

    if (!(background instanceof File)) {
      return NextResponse.json(
        { error: "A PNG or JPEG background image file is required." },
        { status: 400 },
      );
    }

    if (background.type && !ALLOWED_BACKGROUND_MIMES.has(background.type)) {
      return NextResponse.json(
        { error: "Only PNG and JPEG background templates are supported." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await background.arrayBuffer());
    const detectedFormat = isPngOrJpegBuffer(buffer);
    if (!detectedFormat) {
      return NextResponse.json(
        {
          error:
            "Invalid image file. Upload a valid PNG or JPEG background template.",
        },
        { status: 400 },
      );
    }

    const metadata = await sharp(buffer).metadata();
    if (!metadata.width || !metadata.height) {
      return NextResponse.json(
        { error: "Could not read image dimensions from the uploaded file." },
        { status: 400 },
      );
    }

    const ext = detectedFormat === "png" ? ".png" : ".jpg";
    const filename = `${crypto.randomUUID()}${ext}`;

    await initStorage();
    const destPath = resolveStoragePath("backgrounds", session.user.id, filename);
    await fs.mkdir(path.dirname(destPath), { recursive: true });
    await fs.writeFile(destPath, buffer);

    const backgroundUrl = toStorageKey("backgrounds", session.user.id, filename);
    const now = new Date();

    const [created] = await db
      .insert(designs)
      .values({
        userId: session.user.id,
        title,
        backgroundUrl,
        canvasWidth: metadata.width,
        canvasHeight: metadata.height,
        updatedAt: now,
        lastOpenedAt: now,
        createdAt: now,
      })
      .returning();

    let finalDesign = created;
    try {
      const renderedThumb = await generateAndSaveDesignThumbnail({
        userId: session.user.id,
        designId: created.id,
        backgroundUrl: created.backgroundUrl,
        canvasWidth: created.canvasWidth,
        canvasHeight: created.canvasHeight,
        elements: [],
      });

      const [withThumb] = await db
        .update(designs)
        .set({ thumbnailUrl: renderedThumb.thumbnailUrl })
        .where(eq(designs.id, created.id))
        .returning();

      if (withThumb) {
        finalDesign = withThumb;
      }
    } catch (thumbErr) {
      console.warn(
        `[POST /api/designs] Could not generate initial thumbnail for ${created.id}:`,
        thumbErr,
      );
    }

    try {
      revalidatePath("/dashboard");
    } catch {
      // Ignore outside Next.js request lifecycle
    }

    return NextResponse.json(
      {
        design: {
          ...finalDesign,
          thumbnailDataUrl: toStorageApiUrl(
            finalDesign.thumbnailUrl ?? finalDesign.backgroundUrl,
          ),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("[POST /api/designs] Error creating design:", error);
    return NextResponse.json(
      { error: "Failed to create design." },
      { status: 500 },
    );
  }
}
