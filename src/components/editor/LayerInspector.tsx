"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  EyeIcon,
  EyeOffIcon,
  ImageIcon,
  LockIcon,
  Trash2Icon,
  UnlockIcon,
} from "lucide-react";
import { FontSelector } from "@/components/editor/FontSelector";
import type { CustomFontItem } from "@/components/editor/useEditorFonts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import type {
  DesignElementStyles,
  TextHorizontalAlign,
  TextOverflowMode,
  TextVerticalAlign,
} from "@/db/schema";
import {
  layerKindLabel,
  sortLayersForPanel,
  type LayerElement,
} from "@/lib/editor/layers";
import type { BuiltInWebFont } from "@/lib/rendering/font-loader";

export interface LayerInspectorProps {
  layer: LayerElement | null;
  allLayers: readonly LayerElement[];
  builtInFonts?: readonly BuiltInWebFont[];
  customFonts?: readonly CustomFontItem[];
  uploadingFont?: boolean;
  deletingFontId?: string | null;
  fontError?: string | null;
  disabled?: boolean;
  onClearFontError?: () => void;
  onUploadFont?: (file: File, name?: string) => Promise<CustomFontItem | null>;
  onDeleteFont?: (fontId: string) => Promise<boolean>;
  onUpdateLayer: (id: string, patch: Partial<LayerElement>) => void;
  onUpdateStyles: (id: string, patch: Partial<DesignElementStyles>) => void;
  onMove: (id: string, direction: "up" | "down") => void;
  onDelete: (id: string) => void;
}

const OVERFLOW_OPTIONS: Array<{ value: TextOverflowMode; label: string }> = [
  { value: "wrap_then_shrink", label: "Wrap then shrink" },
  { value: "shrink_to_fit", label: "Shrink to fit" },
  { value: "wrap", label: "Wrap" },
  { value: "truncate", label: "Truncate" },
  { value: "overflow", label: "Overflow" },
];

const ALIGN_OPTIONS: Array<{ value: TextHorizontalAlign; label: string }> = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

const VERTICAL_OPTIONS: Array<{ value: TextVerticalAlign; label: string }> = [
  { value: "top", label: "Top" },
  { value: "middle", label: "Middle" },
  { value: "bottom", label: "Bottom" },
];

const FIT_OPTIONS: Array<{
  value: NonNullable<DesignElementStyles["objectFit"]>;
  label: string;
}> = [
  { value: "contain", label: "Contain (preserve aspect)" },
  { value: "cover", label: "Cover (crop to fill)" },
  { value: "fill", label: "Fill (stretch)" },
];

/**
 * Kind-aware layer inspector exposing common properties for every layer and
 * kind-specific controls only for the selected layer. Never exposes an image URL input (T015).
 */
export function LayerInspector({
  layer,
  allLayers,
  builtInFonts,
  customFonts,
  uploadingFont = false,
  deletingFontId = null,
  fontError = null,
  disabled = false,
  onClearFontError,
  onUploadFont,
  onDeleteFont,
  onUpdateLayer,
  onUpdateStyles,
  onMove,
  onDelete,
}: LayerInspectorProps) {
  if (!layer) {
    return (
      <div className="rounded-base border-2 border-dashed border-border bg-background/40 p-5 text-center">
        <p className="font-heading text-xs text-foreground">
          No layer selected
        </p>
        <p className="mt-1 text-xs text-foreground/75">
          Select a layer on the canvas or in the Layers panel to edit its
          properties.
        </p>
      </div>
    );
  }

  const panelOrder = sortLayersForPanel(allLayers);
  const panelIdx = panelOrder.findIndex((item) => item.id === layer.id);
  const isTopmost = panelIdx <= 0;
  const isBottommost = panelIdx === -1 || panelIdx >= panelOrder.length - 1;
  const geometryDisabled = disabled || layer.isLocked;
  const opacityPercent = Math.round((layer.styles.opacity ?? 1) * 100);
  const isLegacyExternalUrl =
    layer.type === "image" &&
    Boolean(
      layer.content?.startsWith("http://") ||
        layer.content?.startsWith("https://"),
    );

  return (
    <div className="space-y-4">
      {/* Header & Quick Layer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="default">{layerKindLabel(layer.type)}</Badge>
          {layer.isLocked ? <Badge variant="warning">Locked</Badge> : null}
          {!layer.isVisible ? <Badge variant="neutral">Hidden</Badge> : null}
        </div>
        <Button
          type="button"
          variant="destructive"
          size="xs"
          disabled={disabled}
          onClick={() => onDelete(layer.id)}
        >
          <Trash2Icon />
          <span>Delete</span>
        </Button>
      </div>

      {/* Common Visibility / Lock / Stacking Order Controls */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant={layer.isVisible ? "neutral" : "default"}
          size="xs"
          disabled={disabled}
          onClick={() =>
            onUpdateLayer(layer.id, { isVisible: !layer.isVisible })
          }
          aria-pressed={!layer.isVisible}
        >
          {layer.isVisible ? <EyeIcon /> : <EyeOffIcon />}
          <span>{layer.isVisible ? "Visible" : "Hidden"}</span>
        </Button>
        <Button
          type="button"
          variant={layer.isLocked ? "default" : "neutral"}
          size="xs"
          disabled={disabled}
          onClick={() => onUpdateLayer(layer.id, { isLocked: !layer.isLocked })}
          aria-pressed={layer.isLocked}
        >
          {layer.isLocked ? <LockIcon /> : <UnlockIcon />}
          <span>{layer.isLocked ? "Locked" : "Unlocked"}</span>
        </Button>
        <Button
          type="button"
          variant="neutral"
          size="icon-xs"
          disabled={disabled || isTopmost}
          onClick={() => onMove(layer.id, "up")}
          aria-label="Bring layer forward"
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
          aria-label="Send layer backward"
          title="Send backward"
        >
          <ArrowDownIcon />
        </Button>
      </div>

      <Separator />

      {/* Kind-Specific Content / Source Section */}
      {layer.type === "placeholder" ? (
        <div className="space-y-1.5">
          <Label htmlFor="inspector-field-key">Field Key</Label>
          <Input
            id="inspector-field-key"
            type="text"
            value={layer.fieldKey ?? ""}
            disabled={disabled}
            aria-invalid={!layer.fieldKey?.trim()}
            onChange={(e) =>
              onUpdateLayer(layer.id, { fieldKey: e.target.value })
            }
            placeholder="e.g. recipient_name"
            className="h-9 font-mono text-xs"
          />
          {!layer.fieldKey?.trim() ? (
            <p
              role="alert"
              className="rounded-base border-2 border-border bg-chart-3/30 px-2.5 py-1.5 text-xs text-foreground"
            >
              Enter a field key so this Dynamic Text layer can receive dataset
              values.
            </p>
          ) : null}
        </div>
      ) : null}

      {layer.type === "static_text" ? (
        <div className="space-y-1.5">
          <Label htmlFor="inspector-static-text">Text Content</Label>
          <Textarea
            id="inspector-static-text"
            rows={3}
            value={layer.content ?? ""}
            disabled={disabled}
            onChange={(e) =>
              onUpdateLayer(layer.id, { content: e.target.value })
            }
            placeholder="Enter fixed text..."
            className="min-h-16 text-xs"
          />
        </div>
      ) : null}

      {layer.type === "image" ? (
        <div className="space-y-3">
          <div className="rounded-base border-2 border-border bg-background/60 p-2.5">
            <div className="flex items-center gap-2 text-xs font-heading text-foreground">
              <ImageIcon className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {layer.styles.assetFileName?.trim() || "Uploaded image"}
              </span>
            </div>
            {isLegacyExternalUrl ? (
              <p className="mt-1 text-[11px] text-foreground/75">
                Legacy external image layer (read-only source). Upload a new
                image layer to replace it with a private file.
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="inspector-object-fit">Image Fit</Label>
            <Select
              value={layer.styles.objectFit ?? "contain"}
              disabled={disabled}
              onValueChange={(val) => {
                if (!val) return;
                onUpdateStyles(layer.id, {
                  objectFit: val as NonNullable<
                    DesignElementStyles["objectFit"]
                  >,
                });
              }}
            >
              <SelectTrigger
                id="inspector-object-fit"
                size="sm"
                className="w-full"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FIT_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      ) : null}

      <Separator />

      {/* Common Geometry & Opacity Section */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-heading text-xs uppercase tracking-wider text-foreground/80">
            Geometry & Opacity
          </h3>
          {layer.isLocked ? (
            <span className="text-[11px] text-foreground/70">
              Unlock to edit geometry
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["posX", "X (px)"],
              ["posY", "Y (px)"],
              ["width", "Width (px)"],
              ["height", "Height (px)"],
              ["rotation", "Rotation (°)"],
            ] as const
          ).map(([prop, labelText]) => (
            <div key={prop} className="space-y-1">
              <Label
                htmlFor={`inspector-${prop}`}
                className="text-xs font-base text-foreground/80"
              >
                {labelText}
              </Label>
              <Input
                id={`inspector-${prop}`}
                type="number"
                min={prop === "width" || prop === "height" ? 1 : undefined}
                value={layer[prop]}
                disabled={geometryDisabled}
                onChange={(e) => {
                  const parsed = Number(e.target.value);
                  if (!Number.isFinite(parsed)) return;
                  if ((prop === "width" || prop === "height") && parsed <= 0) {
                    return;
                  }
                  onUpdateLayer(layer.id, { [prop]: parsed });
                }}
                className="h-8 px-2 text-xs"
              />
            </div>
          ))}

          <div className="space-y-1">
            <Label
              htmlFor="inspector-opacity"
              className="text-xs font-base text-foreground/80"
            >
              Opacity (%)
            </Label>
            <Input
              id="inspector-opacity"
              type="number"
              min={0}
              max={100}
              value={opacityPercent}
              disabled={disabled}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                if (!Number.isFinite(parsed)) return;
                const clamped = Math.min(100, Math.max(0, parsed));
                onUpdateStyles(layer.id, { opacity: clamped / 100 });
              }}
              className="h-8 px-2 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Typography Section — Text Layers Only */}
      {layer.type !== "image" ? (
        <>
          <Separator />
          <div className="space-y-2.5">
            <h3 className="font-heading text-xs uppercase tracking-wider text-foreground/80">
              Typography
            </h3>

            <FontSelector
              value={layer.styles.fontFamily ?? "sans-serif"}
              builtInFonts={builtInFonts}
              customFonts={customFonts}
              disabled={disabled}
              uploading={uploadingFont}
              deletingId={deletingFontId}
              error={fontError}
              onClearError={onClearFontError}
              onChange={(fontFamily) =>
                onUpdateStyles(layer.id, { fontFamily })
              }
              onUploadFont={onUploadFont}
              onDeleteFont={onDeleteFont}
            />

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label
                  htmlFor="inspector-font-size"
                  className="text-xs font-base text-foreground/80"
                >
                  Font Size (px)
                </Label>
                <Input
                  id="inspector-font-size"
                  type="number"
                  min={6}
                  value={layer.styles.fontSizePx ?? 48}
                  disabled={disabled}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (Number.isFinite(parsed) && parsed >= 6) {
                      onUpdateStyles(layer.id, { fontSizePx: parsed });
                    }
                  }}
                  className="h-8 px-2 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label
                  htmlFor="inspector-min-font-size"
                  className="text-xs font-base text-foreground/80"
                >
                  Min Size (px)
                </Label>
                <Input
                  id="inspector-min-font-size"
                  type="number"
                  min={4}
                  value={layer.styles.minFontSizePx ?? 12}
                  disabled={disabled}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (Number.isFinite(parsed) && parsed >= 4) {
                      onUpdateStyles(layer.id, { minFontSizePx: parsed });
                    }
                  }}
                  className="h-8 px-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label
                  htmlFor="inspector-color"
                  className="text-xs font-base text-foreground/80"
                >
                  Color
                </Label>
                <input
                  id="inspector-color"
                  type="color"
                  value={layer.styles.color ?? "#111827"}
                  disabled={disabled}
                  onChange={(e) =>
                    onUpdateStyles(layer.id, { color: e.target.value })
                  }
                  className="h-8 w-full cursor-pointer rounded-base border-2 border-border bg-secondary-background p-0.5 shadow-shadow focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                />
              </div>

              <div className="space-y-1">
                <Label
                  htmlFor="inspector-font-weight"
                  className="text-xs font-base text-foreground/80"
                >
                  Weight
                </Label>
                <Select
                  value={String(layer.styles.fontWeight ?? 600)}
                  disabled={disabled}
                  onValueChange={(val) => {
                    if (!val) return;
                    onUpdateStyles(layer.id, { fontWeight: Number(val) });
                  }}
                >
                  <SelectTrigger
                    id="inspector-font-weight"
                    size="sm"
                    className="w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="400">Regular (400)</SelectItem>
                    <SelectItem value="500">Medium (500)</SelectItem>
                    <SelectItem value="600">Semibold (600)</SelectItem>
                    <SelectItem value="700">Bold (700)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label
                htmlFor="inspector-font-style"
                className="text-xs font-base text-foreground/80"
              >
                Font Style
              </Label>
              <Select
                value={layer.styles.fontStyle ?? "normal"}
                disabled={disabled}
                onValueChange={(val) => {
                  if (val !== "normal" && val !== "italic") return;
                  onUpdateStyles(layer.id, { fontStyle: val });
                }}
              >
                <SelectTrigger
                  id="inspector-font-style"
                  size="sm"
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="normal">Normal</SelectItem>
                  <SelectItem value="italic">Italic</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label
                  htmlFor="inspector-align"
                  className="text-xs font-base text-foreground/80"
                >
                  Align
                </Label>
                <Select
                  value={layer.styles.textAlign ?? "center"}
                  disabled={disabled}
                  onValueChange={(val) => {
                    if (!val) return;
                    onUpdateStyles(layer.id, {
                      textAlign: val as TextHorizontalAlign,
                    });
                  }}
                >
                  <SelectTrigger
                    id="inspector-align"
                    size="sm"
                    className="w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ALIGN_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label
                  htmlFor="inspector-valign"
                  className="text-xs font-base text-foreground/80"
                >
                  Vertical
                </Label>
                <Select
                  value={layer.styles.verticalAlign ?? "middle"}
                  disabled={disabled}
                  onValueChange={(val) => {
                    if (!val) return;
                    onUpdateStyles(layer.id, {
                      verticalAlign: val as TextVerticalAlign,
                    });
                  }}
                >
                  <SelectTrigger
                    id="inspector-valign"
                    size="sm"
                    className="w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VERTICAL_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label
                htmlFor="inspector-overflow"
                className="text-xs font-base text-foreground/80"
              >
                Overflow Mode
              </Label>
              <Select
                value={
                  layer.styles.overflow_behavior?.mode ??
                  layer.styles.overflowMode ??
                  "wrap_then_shrink"
                }
                disabled={disabled}
                onValueChange={(val) => {
                  if (!val) return;
                  const mode = val as TextOverflowMode;
                  onUpdateStyles(layer.id, {
                    overflowMode: mode,
                    overflow_behavior: {
                      ...(layer.styles.overflow_behavior ?? {}),
                      mode,
                    },
                  });
                }}
              >
                <SelectTrigger
                  id="inspector-overflow"
                  size="sm"
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OVERFLOW_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
