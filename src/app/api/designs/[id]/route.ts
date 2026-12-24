import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import {
  designElements,
  designs,
  type DesignElementStyles,
  type DesignElementType,
} from "@/db/schema";
import {
  autoSaveDesignAction,
  type AutoSaveElementInput,
} from "@/server/actions/auto-save";
import { deleteDesignAction } from "@/server/actions/delete-design";
import { AuthError, requireOwnedDesign } from "@/server/auth-guard";

interface RawElementPayload {
  id?: string;
  type: DesignElementType;
  fieldKey?: string | null;
  field_key?: string | null;
  content?: string | null;
  posX?: number;
  pos_x?: number;
  posY?: number;
  pos_y?: number;
  width: number;
  height: number;
  rotation?: number;
  zIndex?: number;
  z_index?: number;
  isLocked?: boolean;
  is_locked?: boolean;
  isVisible?: boolean;
  is_visible?: boolean;
  styles: DesignElementStyles;
}

function normalizeElementPayload(raw: RawElementPayload): AutoSaveElementInput {
  return {
    id: raw.id,
    type: raw.type,
    fieldKey: raw.fieldKey !== undefined ? raw.fieldKey : raw.field_key,
    content: raw.content,
    posX: raw.posX !== undefined ? raw.posX : (raw.pos_x as number),
    posY: raw.posY !== undefined ? raw.posY : (raw.pos_y as number),
    width: raw.width,
    height: raw.height,
    rotation: raw.rotation,
    zIndex: raw.zIndex !== undefined ? raw.zIndex : raw.z_index,
    isLocked: raw.isLocked !== undefined ? raw.isLocked : raw.is_locked,
    isVisible: raw.isVisible !== undefined ? raw.isVisible : raw.is_visible,
    styles: raw.styles,
  };
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Loads a single user-owned design with its ordered elements and refreshes `last_opened_at`.
 */
export async function GET(
  _request: Request,
  context: RouteContext<"/api/designs/[id]">,
) {
  try {
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Design not found." }, { status: 404 });
    }
    const design = await requireOwnedDesign(id);

    const [touched] = await db
      .update(designs)
      .set({ lastOpenedAt: new Date() })
      .where(and(eq(designs.id, design.id), eq(designs.userId, design.userId)))
      .returning();

    const elements = await db
      .select()
      .from(designElements)
      .where(eq(designElements.designId, design.id))
      .orderBy(asc(designElements.zIndex), asc(designElements.createdAt));

    return NextResponse.json({ design: touched ?? design, elements });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    return NextResponse.json(
      { error: "Failed to load design." },
      { status: 500 },
    );
  }
}

/**
 * Auto-saves design metadata and batched elements in a single transaction with
 * optimistic concurrency check (`updated_at`), returning 409 Conflict on stale tabs.
 * Contract: `PUT /api/designs/{id}` in `specs/001-certificate-design-export/contracts/api-spec.md`.
 */
export async function PUT(
  request: Request,
  context: RouteContext<"/api/designs/[id]">,
) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as {
      title?: string;
      updated_at?: string;
      expectedUpdatedAt?: string;
      elements?: RawElementPayload[];
    } | null;

    if (!body || !Array.isArray(body.elements)) {
      return NextResponse.json(
        { error: "Request body must include an elements array." },
        { status: 400 },
      );
    }

    const expectedUpdatedAt = body.expectedUpdatedAt ?? body.updated_at;
    if (!expectedUpdatedAt) {
      return NextResponse.json(
        { error: "updated_at is required for optimistic concurrency control." },
        { status: 400 },
      );
    }

    const result = await autoSaveDesignAction({
      designId: id,
      title: body.title,
      expectedUpdatedAt,
      elements: body.elements.map(normalizeElementPayload),
    });

    if (!result.ok) {
      if (result.status === 409) {
        return NextResponse.json(
          {
            error: result.error,
            code: result.code,
            server_updated_at: result.serverUpdatedAt,
          },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { error: result.error, code: result.code },
        { status: result.status },
      );
    }

    return NextResponse.json(
      {
        design: result.design,
        elements: result.elements,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("[PUT /api/designs/[id]] Auto-save failed:", error);
    return NextResponse.json(
      { error: "Failed to save design." },
      { status: 500 },
    );
  }
}

/**
 * Permanently deletes a user-owned design, its elements, export jobs, and storage files.
 * Contract: `DELETE /api/designs/{id}` -> 204 No Content.
 */
export async function DELETE(
  _request: Request,
  context: RouteContext<"/api/designs/[id]">,
) {
  const { id } = await context.params;
  const result = await deleteDesignAction(id);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status },
    );
  }

  return new NextResponse(null, { status: 204 });
}
