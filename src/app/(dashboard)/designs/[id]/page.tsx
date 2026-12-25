import { asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  CanvasEditor,
  type EditorElement,
} from "@/components/editor/CanvasEditor";
import { db } from "@/db/client";
import { designElements } from "@/db/schema";
import {
  AuthError,
  getCurrentSession,
  requireOwnedDesign,
} from "@/server/auth-guard";

export const metadata = {
  title: "Design Editor",
};

function toBackgroundSrc(storageKey: string): string {
  const encodedKey = storageKey
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
  return `/api/storage/${encodedKey}`;
}

/**
 * Authenticated design editor page wiring persisted design geometry, background,
 * and elements into `CanvasEditor` with server-side ownership enforcement.
 */
export default async function DesignEditorPage({
  params,
}: PageProps<"/designs/[id]">) {
  const { id } = await params;
  const session = await getCurrentSession();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  let design: Awaited<ReturnType<typeof requireOwnedDesign>>;
  try {
    design = await requireOwnedDesign(id, session.user.id);
  } catch (error) {
    if (error instanceof AuthError) {
      notFound();
    }
    throw error;
  }

  const rows = await db
    .select()
    .from(designElements)
    .where(eq(designElements.designId, design.id))
    .orderBy(asc(designElements.zIndex), asc(designElements.createdAt));

  const initialElements: EditorElement[] = rows.map((row) => ({
    id: row.id,
    type: row.type,
    fieldKey: row.fieldKey,
    content: row.content,
    posX: row.posX,
    posY: row.posY,
    width: row.width,
    height: row.height,
    rotation: row.rotation,
    zIndex: row.zIndex,
    isLocked: row.isLocked,
    isVisible: row.isVisible,
    styles: row.styles,
  }));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/dashboard"
          className="text-sm font-medium text-neutral-600 hover:underline dark:text-neutral-400"
        >
          ← Back to dashboard
        </Link>
      </div>
      <CanvasEditor
        designId={design.id}
        title={design.title}
        backgroundSrc={toBackgroundSrc(design.backgroundUrl)}
        canvasWidth={design.canvasWidth}
        canvasHeight={design.canvasHeight}
        initialElements={initialElements}
        initialUpdatedAt={design.updatedAt.toISOString()}
      />
    </div>
  );
}
