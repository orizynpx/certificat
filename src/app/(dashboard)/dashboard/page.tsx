import fs from "node:fs/promises";
import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  DashboardClient,
  type DashboardDesignItem,
} from "@/components/dashboard/DashboardClient";
import { db } from "@/db/client";
import { designs } from "@/db/schema";
import {
  assertStorageKeyOwnership,
  getCurrentSession,
} from "@/server/auth-guard";

export const metadata = {
  title: "Dashboard",
};

async function loadThumbnailDataUrl(
  thumbnailUrl: string | null,
  ownerUserId: string,
): Promise<string | null> {
  if (!thumbnailUrl) return null;

  if (
    thumbnailUrl.startsWith("data:") ||
    thumbnailUrl.startsWith("http://") ||
    thumbnailUrl.startsWith("https://")
  ) {
    return thumbnailUrl;
  }

  try {
    const filePath = assertStorageKeyOwnership(thumbnailUrl, ownerUserId, [
      "thumbnails",
    ]);
    const bytes = await fs.readFile(filePath);
    return `data:image/jpeg;base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

async function DashboardContent() {
  const session = await getCurrentSession();
  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const ownedDesigns = await db
    .select()
    .from(designs)
    .where(eq(designs.userId, session.user.id))
    .orderBy(desc(designs.lastOpenedAt));

  const items: DashboardDesignItem[] = await Promise.all(
    ownedDesigns.map(async (design) => ({
      id: design.id,
      title: design.title,
      canvasWidth: design.canvasWidth,
      canvasHeight: design.canvasHeight,
      thumbnailDataUrl: await loadThumbnailDataUrl(
        design.thumbnailUrl,
        session.user.id,
      ),
      updatedAt: design.updatedAt.toISOString(),
      lastOpenedAt: design.lastOpenedAt.toISOString(),
      createdAt: design.createdAt.toISOString(),
    })),
  );

  return <DashboardClient initialDesigns={items} />;
}

function DashboardLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="h-7 w-40 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
          <div className="h-4 w-64 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
        </div>
        <div className="h-9 w-28 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="aspect-[16/10] animate-pulse bg-neutral-200 dark:bg-neutral-800" />
            <div className="space-y-2 p-4">
              <div className="h-5 w-3/4 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Authenticated user design dashboard listing saved designs with ~400px JPEG
 * thumbnails, titles, and `last_opened_at` per FR-014 (T016).
 */
export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardLoadingSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}
