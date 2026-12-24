import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { deleteCustomFontAction } from "@/server/actions/fonts";
import {
  assertStorageKeyOwnership,
  AuthError,
  requireOwnedCustomFont,
} from "@/server/auth-guard";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Serves exact stored custom font bytes to the owning user so browser preview
 * and backend export use identical font bytes (Principle II & Principle V).
 */
export async function GET(
  _request: Request,
  context: RouteContext<"/api/fonts/[id]">,
) {
  try {
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Custom font not found." }, { status: 404 });
    }

    const font = await requireOwnedCustomFont(id);
    const absPath = assertStorageKeyOwnership(font.fileUrl, font.userId, [
      "fonts",
    ]);
    const bytes = await fs.readFile(absPath);
    const mimeType = font.fileUrl.toLowerCase().endsWith(".woff2")
      ? "font/woff2"
      : "font/ttf";

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return NextResponse.json(
        { error: "Custom font file is missing from storage." },
        { status: 404 },
      );
    }
    console.error("[GET /api/fonts/[id]] Failed to serve font:", error);
    return NextResponse.json(
      { error: "Failed to load custom font." },
      { status: 500 },
    );
  }
}

/**
 * Deletes a user-owned custom font and its stored file.
 */
export async function DELETE(
  _request: Request,
  context: RouteContext<"/api/fonts/[id]">,
) {
  const { id } = await context.params;
  const result = await deleteCustomFontAction(id);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status },
    );
  }

  return new NextResponse(null, { status: 204 });
}
