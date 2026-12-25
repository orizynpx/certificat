"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { deleteDesignAction } from "@/server/actions/delete-design";
import { updateDesignTitleAction } from "@/server/actions/designs";

export interface DashboardDesignItem {
  id: string;
  title: string;
  canvasWidth: number;
  canvasHeight: number;
  thumbnailDataUrl: string | null;
  updatedAt: string;
  lastOpenedAt: string;
  createdAt: string;
}

interface DashboardClientProps {
  initialDesigns: DashboardDesignItem[];
}

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function formatLastOpened(isoDate: string, hydrated: boolean): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "Unknown";
  }
  if (!hydrated) {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(date);
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function DashboardClient({ initialDesigns }: DashboardClientProps) {
  const router = useRouter();
  const isHydrated = useIsHydrated();
  const [prevInitialDesigns, setPrevInitialDesigns] =
    useState<DashboardDesignItem[]>(initialDesigns);
  const [designs, setDesigns] = useState<DashboardDesignItem[]>(initialDesigns);

  if (prevInitialDesigns !== initialDesigns) {
    setPrevInitialDesigns(initialDesigns);
    setDesigns(initialDesigns);
  }

  // Create new design state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [backgroundFile, setBackgroundFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renamePending, setRenamePending] = useState(false);
  const renameFormRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (!renamingId || renamePending) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (renameFormRef.current?.contains(target)) return;
      if (target.closest("[data-rename-trigger]")) return;
      setRenamingId(null);
      setRenameDraft("");
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setRenamingId(null);
        setRenameDraft("");
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [renamingId, renamePending]);

  // Explicit delete confirmation state (US3 Scenario 6)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // General feedback banners
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  async function handleCreateDesign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setActionError(null);

    if (!backgroundFile) {
      setCreateError("Please choose a PNG or JPEG background image.");
      return;
    }

    setCreating(true);
    try {
      const formData = new FormData();
      formData.append("background", backgroundFile);
      if (newTitle.trim().length > 0) {
        formData.append("title", newTitle.trim());
      }

      const response = await fetch("/api/designs", {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        design?: {
          id: string;
          title: string;
          canvasWidth: number;
          canvasHeight: number;
          thumbnailDataUrl?: string | null;
          updatedAt: string;
          lastOpenedAt: string;
          createdAt: string;
        };
        error?: string;
      };

      if (!response.ok || !payload.design) {
        setCreateError(payload.error ?? "Failed to create design.");
        return;
      }

      const created: DashboardDesignItem = {
        id: payload.design.id,
        title: payload.design.title,
        canvasWidth: payload.design.canvasWidth,
        canvasHeight: payload.design.canvasHeight,
        thumbnailDataUrl: payload.design.thumbnailDataUrl ?? null,
        updatedAt: payload.design.updatedAt,
        lastOpenedAt: payload.design.lastOpenedAt,
        createdAt: payload.design.createdAt,
      };

      setDesigns((prev) => [created, ...prev]);
      setNewTitle("");
      setBackgroundFile(null);
      setShowCreateForm(false);
      router.refresh();
    } catch {
      setCreateError("Network error while creating design.");
    } finally {
      setCreating(false);
    }
  }

  function startRename(design: DashboardDesignItem) {
    setActionError(null);
    setConfirmDeleteId(null);
    setRenamingId(design.id);
    setRenameDraft(design.title);
  }

  async function submitRename(designId: string) {
    const cleaned = renameDraft.trim();
    if (!cleaned) {
      setActionError("Design title cannot be empty.");
      return;
    }

    setActionError(null);
    setRenamePending(true);
    try {
      const updated = await updateDesignTitleAction(designId, cleaned);
      setDesigns((prev) =>
        prev.map((item) =>
          item.id === designId
            ? {
                ...item,
                title: updated.title,
                updatedAt:
                  updated.updatedAt instanceof Date
                    ? updated.updatedAt.toISOString()
                    : String(updated.updatedAt),
              }
            : item,
        ),
      );
      setRenamingId(null);
      setRenameDraft("");
      router.refresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to rename design.",
      );
    } finally {
      setRenamePending(false);
    }
  }

  async function confirmDelete(designId: string) {
    setActionError(null);
    setActionNotice(null);
    setDeletingId(designId);
    try {
      const result = await deleteDesignAction(designId);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }

      setDesigns((prev) => prev.filter((item) => item.id !== designId));
      setConfirmDeleteId(null);
      if (result.notification) {
        setActionNotice(result.notification);
      }
      router.refresh();
    } catch {
      setActionError("Failed to delete design.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-heading tracking-tight sm:text-3xl">
            Your Designs
          </h1>
          <p className="text-sm text-foreground/75">
            {designs.length === 0
              ? "Upload a PNG or JPEG template background to create your first personalized design."
              : `${designs.length} saved ${designs.length === 1 ? "design" : "designs"}, sorted by last opened.`}
          </p>
        </div>

        <Button
          type="button"
          variant={showCreateForm ? "neutral" : "default"}
          onClick={() => {
            setShowCreateForm((prev) => !prev);
            setCreateError(null);
          }}
        >
          {showCreateForm ? "Close" : "+ New Design"}
        </Button>
      </div>

      {/* Create Design Upload Panel */}
      {showCreateForm ? (
        <Card>
          <CardHeader>
            <CardTitle>Create New Design</CardTitle>
            <CardDescription>
              Upload a PNG or JPEG template background. Its intrinsic pixel
              dimensions become your design&apos;s canvas size.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateDesign} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="new-design-title">Title (optional)</Label>
                  <Input
                    id="new-design-title"
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. Certificate of Completion"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="new-design-background">
                    Background Template (PNG or JPEG)
                  </Label>
                  <Input
                    id="new-design-background"
                    type="file"
                    accept="image/png,image/jpeg"
                    required
                    onChange={(e) =>
                      setBackgroundFile(e.target.files?.[0] ?? null)
                    }
                    className="h-auto py-1.5"
                  />
                </div>
              </div>

              {createError ? (
                <p
                  role="alert"
                  className="rounded-base border-2 border-border bg-destructive/15 px-3 py-2 text-sm font-heading text-destructive shadow-shadow"
                >
                  {createError}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="neutral"
                  size="sm"
                  onClick={() => {
                    setShowCreateForm(false);
                    setCreateError(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={creating}>
                  {creating ? "Creating..." : "Create Design"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {actionNotice ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-base border-2 border-border bg-chart-3/40 px-4 py-2.5 text-sm font-heading text-foreground shadow-shadow"
        >
          <span>{actionNotice}</span>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={() => setActionNotice(null)}
          >
            Dismiss
          </Button>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-base border-2 border-border bg-destructive/15 px-4 py-2.5 text-sm font-heading text-destructive shadow-shadow"
        >
          <span>{actionError}</span>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={() => setActionError(null)}
          >
            Dismiss
          </Button>
        </div>
      ) : null}

      {/* Designs Grid or Empty State */}
      {designs.length === 0 ? (
        <Card className="border-dashed text-center">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-10">
            <Badge variant="default">Empty workspace</Badge>
            <h2 className="text-lg font-heading">No designs yet</h2>
            <p className="max-w-md text-sm text-foreground/75">
              Start by uploading a PNG or JPEG certificate template. Your
              layouts auto-save with thumbnail previews right here.
            </p>
            <Button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="mt-2"
            >
              + Upload Template Background
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {designs.map((design) => {
            const isRenaming = renamingId === design.id;
            const isConfirmingDelete = confirmDeleteId === design.id;
            const isDeleting = deletingId === design.id;

            return (
              <Card key={design.id} size="sm" className="pt-0">
                {/* Preview Thumbnail */}
                <Link
                  href={`/designs/${design.id}`}
                  className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden border-b-2 border-border bg-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  {design.thumbnailDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={design.thumbnailDataUrl}
                      alt={`${design.title} preview thumbnail`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1 px-4 text-center text-foreground/70">
                      <span className="text-xs font-heading uppercase tracking-wider">
                        Preview Pending
                      </span>
                      <span className="font-mono text-xs">
                        {design.canvasWidth} × {design.canvasHeight} px
                      </span>
                    </div>
                  )}
                  <Badge
                    variant="neutral"
                    className="absolute right-2 bottom-2 font-mono text-[11px]"
                  >
                    {design.canvasWidth} × {design.canvasHeight}
                  </Badge>
                </Link>

                {/* Card Body */}
                <CardContent className="flex-1 space-y-2">
                  {isRenaming ? (
                    <form
                      ref={renameFormRef}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitRename(design.id);
                      }}
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      <Input
                        type="text"
                        aria-label="Design title"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        autoFocus
                        disabled={renamePending}
                        className="h-8 min-w-0 flex-1 text-sm"
                      />
                      <Button
                        type="submit"
                        size="xs"
                        disabled={renamePending}
                      >
                        {renamePending ? "..." : "Save"}
                      </Button>
                      <Button
                        type="button"
                        variant="neutral"
                        size="xs"
                        onClick={() => {
                          setRenamingId(null);
                          setRenameDraft("");
                        }}
                        disabled={renamePending}
                      >
                        Cancel
                      </Button>
                    </form>
                  ) : (
                    <h2 className="truncate text-base font-heading">
                      <Link
                        href={`/designs/${design.id}`}
                        className="rounded-base underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        {design.title}
                      </Link>
                    </h2>
                  )}

                  <p className="text-xs text-foreground/70">
                    Last opened{" "}
                    <time dateTime={design.lastOpenedAt}>
                      {formatLastOpened(design.lastOpenedAt, isHydrated)}
                    </time>
                  </p>
                </CardContent>

                {/* Delete Confirmation or Action Footer */}
                <CardFooter className="flex-col items-stretch gap-2">
                  {isConfirmingDelete ? (
                    <div className="space-y-2 rounded-base border-2 border-border bg-destructive/15 p-2.5">
                      <p className="text-xs font-heading text-destructive">
                        Permanently delete this design, its elements, and
                        associated files?
                      </p>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="neutral"
                          size="xs"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isDeleting}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          onClick={() => void confirmDelete(design.id)}
                          disabled={isDeleting}
                        >
                          {isDeleting ? "Deleting..." : "Confirm Delete"}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        href={`/designs/${design.id}`}
                        className={cn(
                          buttonVariants({ variant: "default", size: "xs" }),
                        )}
                      >
                        Open
                      </Link>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="neutral"
                          size="xs"
                          data-rename-trigger={design.id}
                          onClick={() => startRename(design)}
                        >
                          Rename
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          onClick={() => {
                            setRenamingId(null);
                            setActionError(null);
                            setConfirmDeleteId(design.id);
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  )}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
