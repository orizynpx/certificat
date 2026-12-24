import { NextResponse } from "next/server";
import type { ExportFormat } from "@/db/schema";
import {
  renderSingleDesign,
  type RenderableElement,
} from "@/server/actions/export-single";
import { AuthError } from "@/server/auth-guard";

const VALID_FORMATS = new Set<ExportFormat>(["png", "jpeg", "pdf"]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
      format?: ExportFormat;
      sampleData?: Record<string, string>;
      elements?: RenderableElement[];
    };

    const format = body.format ?? "png";
    if (!VALID_FORMATS.has(format)) {
      return NextResponse.json(
        { error: "Invalid export format. Use png, jpeg, or pdf." },
        { status: 400 },
      );
    }

    const result = await renderSingleDesign(id, {
      format,
      sampleData: body.sampleData,
      elementsOverride: body.elements,
    });

    return new NextResponse(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        "Content-Type": result.mimeType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("[POST /api/designs/[id]/export] Export failed:", error);
    return NextResponse.json(
      { error: "Failed to export design." },
      { status: 500 },
    );
  }
}
