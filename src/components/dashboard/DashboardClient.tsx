"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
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

function formatLastOpened(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "Unknown";
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function DashboardClient({ initialDesigns }: DashboardClientProps) {
  const router = useRouter();
  const [designs, setDesigns] = useState<DashboardDesignItem[]>(initialDesigns);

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
        thumbnailDataUrl: null,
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
          <h1 className="text-2xl font-semibold tracking-tight">
            Your Designs
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {designs.length === 0
              ? "Upload a PNG or JPEG template background to create your first personalized design."
              : `${designs.length} saved ${designs.length === 1 ? "design" : "designs"}, sorted by last opened.`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreateForm((prev) => !prev);
            setCreateError(null);
          }}
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          {showCreateForm ? "Close" : "+ New Design"}
        </button>
      </div>

      {/* Create Design Upload Panel */}
      {showCreateForm ? (
        <form
          onSubmit={handleCreateDesign}
          className="space-y-4 rounded-lg border border-neutral-200 bg-white p-5 shadow-xs dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold">Create New Design</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Upload a PNG or JPEG template background. Its intrinsic pixel
              dimensions become your design&apos;s canvas size.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="new-design-title"
                className="block text-sm font-medium"
              >
                Title (optional)
              </label>
              <input
                id="new-design-title"
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Certificate of Completion"
                className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-neutral-900 dark:border-neutral-700 dark:focus:border-neutral-100"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="new-design-background"
                className="block text-sm font-medium"
              >
                Background Template (PNG or JPEG)
              </label>
              <input
                id="new-design-background"
                type="file"
                accept="image/png,image/jpeg"
                required
                onChange={(e) =>
                  setBackgroundFile(e.target.files?.[0] ?? null)
                }
                className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm file:mr-3 file:rounded file:border-0 file:bg-neutral-100 file:px-2.5 file:py-1 file:text-xs file:font-medium dark:border-neutral-700 dark:file:bg-neutral-800"
              />
            </div>
          </div>

          {createError ? (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
              {createError}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setCreateError(null);
              }}
              className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
            >
              {creating ? "Creating..." : "Create Design"}
            </button>
          </div>
        </form>
      ) : null}

      {actionNotice ? (
        <div
          role="status"
          className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-xs font-medium underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between rounded-md bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-medium underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Designs Grid or Empty State */}
      {designs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-neutral-300 bg-white px-6 py-16 text-center dark:border-neutral-800 dark:bg-neutral-900">
          <h2 className="text-base font-semibold">No designs yet</h2>
          <p className="mt-1 max-w-md text-sm text-neutral-600 dark:text-neutral-400">
            Start by uploading a PNG or JPEG certificate template. Your layouts
            auto-save with thumbnail previews right here.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateForm(true)}
            className="mt-4 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
          >
            + Upload Template Background
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {designs.map((design) => {
            const isRenaming = renamingId === design.id;
            const isConfirmingDelete = confirmDeleteId === design.id;
            const isDeleting = deletingId === design.id;

            return (
              <article
                key={design.id}
                className="flex flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xs transition-shadow hover:shadow-sm dark:border-neutral-800 dark:bg-neutral-900"
              >
                {/* Preview Thumbnail */}
                <Link
                  href={`/designs/${design.id}`}
                  className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden border-b border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-950"
                >
                  {design.thumbnailDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={design.thumbnailDataUrl}
                      alt={`${design.title} preview thumbnail`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1 px-4 text-center text-neutral-500">
                      <span className="text-xs font-medium uppercase tracking-wider">
                        Preview Pending
                      </span>
                      <span className="font-mono text-xs">
                        {design.canvasWidth} × {design.canvasHeight} px
                      </span>
                    </div>
                  )}
                  <span className="absolute right-2 bottom-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[11px] text-white">
                    {design.canvasWidth} × {design.canvasHeight}
                  </span>
                </Link>

                {/* Card Body */}
                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div className="space-y-1.5">
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void submitRename(design.id);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          aria-label="Design title"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          autoFocus
                          disabled={renamePending}
                          className="min-w-0 flex-1 rounded border border-neutral-300 bg-transparent px-2 py-1 text-sm font-medium outline-none focus:border-neutral-900 dark:border-neutral-700 dark:focus:border-neutral-100"
                        />
                        <button
                          type="submit"
                          disabled={renamePending}
                          className="rounded bg-neutral-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
                        >
                          {renamePending ? "..." : "Save"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(null);
                            setRenameDraft("");
                          }}
                          disabled={renamePending}
                          className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <h2 className="truncate text-base font-semibold">
                        <Link
                          href={`/designs/${design.id}`}
                          className="hover:underline"
                        >
                          {design.title}
                        </Link>
                      </h2>
                    )}

                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Last opened{" "}
                      <time dateTime={design.lastOpenedAt}>
                        {formatLastOpened(design.lastOpenedAt)}
                      </time>
                    </p>
                  </div>

                  {/* Delete Confirmation or Action Buttons */}
                  {isConfirmingDelete ? (
                    <div className="space-y-2 rounded-md border border-red-200 bg-red-50 p-2.5 dark:border-red-900/60 dark:bg-red-950/40">
                      <p className="text-xs text-red-800 dark:text-red-200">
                        Permanently delete this design, its elements, and
                        associated files?
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isDeleting}
                          className="rounded border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void confirmDelete(design.id)}
                          disabled={isDeleting}
                          className="rounded bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                        >
                          {isDeleting ? "Deleting..." : "Confirm Delete"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                      <Link
                        href={`/designs/${design.id}`}
                        className="rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
                      >
                        Open
                      </Link>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startRename(design)}
                          className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(null);
                            setActionError(null);
                            setConfirmDeleteId(design.id);
                          }}
                          className="rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
