import { NextResponse } from "next/server";
import { BUILT_IN_WEB_FONTS } from "@/lib/rendering/font-loader";
import {
  listCustomFontsAction,
  uploadCustomFontAction,
} from "@/server/actions/fonts";
import { AuthError } from "@/server/auth-guard";

/**
 * Lists built-in web fonts and the authenticated user's uploaded custom fonts.
 */
export async function GET() {
  try {
    const customFonts = await listCustomFontsAction();
    return NextResponse.json(
      {
        built_in_fonts: BUILT_IN_WEB_FONTS,
        custom_fonts: customFonts.map((font) => ({
          ...font,
          download_url: `/api/fonts/${font.id}`,
        })),
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    return NextResponse.json(
      { error: "Failed to list fonts." },
      { status: 500 },
    );
  }
}

/**
 * Uploads a `.ttf` or `.woff2` custom font owned by the authenticated user.
 * Contract: `POST /api/fonts` (`specs/001-certificate-design-export/contracts/api-spec.md`).
 */
export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const result = await uploadCustomFontAction(formData);

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status },
      );
    }

    return NextResponse.json(
      {
        font: {
          ...result.font,
          download_url: `/api/fonts/${result.font.id}`,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[POST /api/fonts] Upload failed:", error);
    return NextResponse.json(
      { error: "Failed to upload custom font." },
      { status: 500 },
    );
  }
}
