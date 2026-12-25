"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  EyeIcon,
  EyeOffIcon,
  ImageIcon,
  LayersIcon,
  LockIcon,
  Trash2Icon,
  TypeIcon,
  UnlockIcon,
  VariableIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  deriveLayerLabel,
  sortLayersForPanel,
  type LayerElement,
} from "@/lib/editor/layers";
import { cn } from "@/lib/utils";

export interface LayersPanelProps {
  layers: readonly LayerElement[];
  selectedId: string | null;
  disabled?: boolean;
  announcement?: string | null;
  onSelect: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onToggleLock: (id: string) => void;
  onMove: (id: string, direction: "up" | "down") => void;
  onDelete: (id: string) => void;
}

function LayerKindIcon({ type }: { type: LayerElement["type"] }) {
  switch (type) {
    case "placeholder":
      return <VariableIcon className="size-3.5 shrink-0" aria-hidden="true" />;
    case "static_text":
      return <TypeIcon className="size-3.5 shrink-0" aria-hidden="true" />;
    case "image":
      return <ImageIcon className="size-3.5 shrink-0" aria-hidden="true" />;
  }
}

/**
 * Unified Photoshop-style Layers panel listing all layers topmost-first with
 * selection, visibility, lock, stacking-order reorder, and delete actions (T014).
 */
export function LayersPanel({
  layers,
  selectedId,
  disabled = false,
  announcement = null,
  onSelect,
  onToggleVisible,
  onToggleLock,
  onMove,
  onDelete,
}: LayersPanelProps) {
  const orderedTopFirst = sortLayersForPanel(layers);
  const selectedRowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedId && selectedRowRef.current) {
      selectedRowRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [selectedId, layers.length]);

  return (
    <section
      aria-label="Layers"
      className="flex flex-col rounded-base border-2 border-border bg-secondary-background shadow-shadow"
    >
      <div className="flex items-center justify-between gap-2 border-b-2 border-border bg-background/60 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <LayersIcon className="size-4 shrink-0" aria-hidden="true" />
          <h2 className="font-heading text-xs uppercase tracking-wider text-foreground">
            Layers
          </h2>
        </div>
        <Badge variant="neutral">{layers.length}</Badge>
      </div>

      <div aria-live="polite" className="sr-only">
        {announcement ?? ""}
      </div>

      {orderedTopFirst.length === 0 ? (
        <div className="p-4 text-center">
          <p className="font-heading text-xs text-foreground">No layers yet</p>
          <p className="mt-1 text-xs text-foreground/75">
            Use the <strong>Add Layer</strong> menu in the toolbar to add
            Dynamic Text, Static Text, or an Image, or drop image files onto the
            canvas.
          </p>
        </div>
      ) : (
        <div
          role="list"
          className="max-h-[420px] divide-y-2 divide-border overflow-y-auto"
        >
          {orderedTopFirst.map((layer, panelIndex) => {
            const isSelected = layer.id === selectedId;
            const isTopmost = panelIndex === 0;
            const isBottommost = panelIndex === orderedTopFirst.length - 1;
            const label = deriveLayerLabel(layer);

            return (
              <div
                key={layer.id}
                role="listitem"
                ref={isSelected ? selectedRowRef : undefined}
                className={cn(
                  "flex items-center gap-1.5 px-2 py-2 transition-colors",
                  isSelected
                    ? "bg-main/20"
                    : "bg-secondary-background hover:bg-background/60",
                  !layer.isVisible && "opacity-65",
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelect(layer.id)}
                  aria-current={isSelected ? "true" : undefined}
                  className={cn(
                    "flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-base border-2 px-2 py-1 text-left transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                    isSelected
                      ? "border-border bg-main text-main-foreground"
                      : "border-transparent text-foreground hover:border-border/50",
                  )}
                >
                  <LayerKindIcon type={layer.type} />
                  <span className="truncate text-xs font-heading">{label}</span>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="neutral"
                    size="icon-xs"
                    disabled={disabled || isTopmost}
                    onClick={() => onMove(layer.id, "up")}
                    aria-label={`Move ${label} up`}
                    title="Bring forward"
                  >
                    <ArrowUpIcon />
                  </Button>
                  <Button
                    type="button"
                    variant="neutral"
                    size="icon-xs"
                    disabled={disabled || isBottommost}
                    onClick={() => onMove(layer.id, "down")}
                    aria-label={`Move ${label} down`}
                    title="Send backward"
                  >
                    <ArrowDownIcon />
                  </Button>
                  <Button
                    type="button"
                    variant={layer.isVisible ? "neutral" : "default"}
                    size="icon-xs"
                    disabled={disabled}
                    onClick={() => onToggleVisible(layer.id)}
                    aria-label={
                      layer.isVisible ? `Hide ${label}` : `Show ${label}`
                    }
                    aria-pressed={!layer.isVisible}
                    title={layer.isVisible ? "Hide layer" : "Show layer"}
                  >
                    {layer.isVisible ? <EyeIcon /> : <EyeOffIcon />}
                  </Button>
                  <Button
                    type="button"
                    variant={layer.isLocked ? "default" : "neutral"}
                    size="icon-xs"
                    disabled={disabled}
                    onClick={() => onToggleLock(layer.id)}
                    aria-label={
                      layer.isLocked ? `Unlock ${label}` : `Lock ${label}`
                    }
                    aria-pressed={layer.isLocked}
                    title={layer.isLocked ? "Unlock layer" : "Lock layer"}
                  >
                    {layer.isLocked ? <LockIcon /> : <UnlockIcon />}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="icon-xs"
                    disabled={disabled}
                    onClick={() => onDelete(layer.id)}
                    aria-label={`Delete ${label}`}
                    title="Delete layer"
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
