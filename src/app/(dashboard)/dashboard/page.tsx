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

function toStorageApiUrl(storageKey: string): string {
  const encoded = storageKey
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
  return `/api/storage/${encoded}`;
}

async function loadThumbnailDataUrl(
  thumbnailUrl: string | null,
  backgroundUrl: string,
  ownerUserId: string,
): Promise<string | null> {
  if (thumbnailUrl) {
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
      // Fall through to background preview if thumbnail file is not yet written
    }
  }

  return backgroundUrl ? toStorageApiUrl(backgroundUrl) : null;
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
        design.backgroundUrl,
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
      <div className="rounded-base border-2 border-border bg-secondary-background p-5 shadow-shadow">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="h-7 w-40 animate-pulse rounded-base bg-background" />
            <div className="h-4 w-64 animate-pulse rounded-base bg-background" />
          </div>
          <div className="h-10 w-32 animate-pulse rounded-base bg-background" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-shadow"
          >
            <div className="aspect-[16/10] animate-pulse border-b-2 border-border bg-background" />
            <div className="space-y-2 p-4">
              <div className="h-5 w-3/4 animate-pulse rounded-base bg-background" />
              <div className="h-3.5 w-1/2 animate-pulse rounded-base bg-background" />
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
