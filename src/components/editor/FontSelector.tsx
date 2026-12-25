"use client";

import { CheckIcon, PlusIcon, Trash2Icon, TypeIcon, UploadIcon } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type { CustomFontItem } from "@/components/editor/useEditorFonts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { resolvePreviewFontFamily } from "@/lib/editor/fonts";
import {
  BUILT_IN_WEB_FONTS,
  type BuiltInWebFont,
} from "@/lib/rendering/font-loader";

export interface FontSelectorProps {
  value: string;
  builtInFonts?: readonly BuiltInWebFont[];
  customFonts?: readonly CustomFontItem[];
  disabled?: boolean;
  uploading?: boolean;
  deletingId?: string | null;
  error?: string | null;
  onClearError?: () => void;
  onChange: (fontFamily: string) => void;
  onUploadFont?: (file: File, name?: string) => Promise<CustomFontItem | null>;
  onDeleteFont?: (fontId: string) => Promise<boolean>;
}

const UPLOAD_FONT_ACTION_VALUE = "__upload_custom_font__";

/**
 * Blue neobrutalist font picker + custom font manager dialog (`.ttf` / `.woff2`).
 * Lists user-uploaded custom fonts alongside built-in web fonts and lets users
 * upload or remove custom fonts directly from the Typography inspector.
 */
export function FontSelector({
  value,
  builtInFonts = BUILT_IN_WEB_FONTS,
  customFonts = [],
  disabled = false,
  uploading = false,
  deletingId = null,
  error = null,
  onClearError,
  onChange,
  onUploadFont,
  onDeleteFont,
}: FontSelectorProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [fontName, setFontName] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const normalizedValue = value?.trim() || "sans-serif";
  const allKnownNames = new Set([
    ...builtInFonts.map((f) => f.family),
    ...customFonts.map((f) => f.name),
  ]);
  const hasUnknownCurrent = !allKnownNames.has(normalizedValue);

  async function handleUploadSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    setUploadNotice(null);
    onClearError?.();

    if (!selectedFile) {
      setLocalError("Choose a .ttf or .woff2 font file first.");
      return;
    }

    if (!onUploadFont) return;

    const uploaded = await onUploadFont(selectedFile, fontName.trim() || undefined);
    if (!uploaded) return;

    onChange(uploaded.name);
    setFontName("");
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setUploadNotice(`Font "${uploaded.name}" added and applied to this layer.`);
  }

  async function handleDelete(font: CustomFontItem) {
    if (!onDeleteFont) return;
    setLocalError(null);
    setUploadNotice(null);
    const deleted = await onDeleteFont(font.id);
    if (deleted && normalizedValue === font.name) {
      onChange("Inter");
    }
  }

  const displayedError = localError ?? error;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label
          htmlFor="inspector-font-family"
          className="text-xs font-base text-foreground/80"
        >
          Font Family
        </Label>
        {onUploadFont ? (
          <Button
            type="button"
            variant="neutral"
            size="xs"
            disabled={disabled}
            onClick={() => {
              setLocalError(null);
              setUploadNotice(null);
              onClearError?.();
              setDialogOpen(true);
            }}
            className="h-6 px-2 text-[11px]"
          >
            <PlusIcon className="size-3" />
            <span>Add Font</span>
          </Button>
        ) : null}
      </div>

      <Select
        value={normalizedValue}
        disabled={disabled}
        onValueChange={(nextValue) => {
          if (!nextValue) return;
          if (nextValue === UPLOAD_FONT_ACTION_VALUE) {
            setLocalError(null);
            setUploadNotice(null);
            onClearError?.();
            setDialogOpen(true);
            return;
          }
          onChange(nextValue);
        }}
      >
        <SelectTrigger
          id="inspector-font-family"
          size="sm"
          className="w-full"
          style={{ fontFamily: resolvePreviewFontFamily(normalizedValue) }}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {hasUnknownCurrent ? (
            <>
              <SelectGroup>
                <SelectLabel>Current</SelectLabel>
                <SelectItem value={normalizedValue}>
                  <span>{normalizedValue}</span>
                </SelectItem>
              </SelectGroup>
              <SelectSeparator />
            </>
          ) : null}

          {customFonts.length > 0 ? (
            <>
              <SelectGroup>
                <SelectLabel>Custom Fonts</SelectLabel>
                {customFonts.map((font) => (
                  <SelectItem key={font.id} value={font.name}>
                    <span
                      style={{
                        fontFamily: resolvePreviewFontFamily(font.name),
                      }}
                    >
                      {font.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectGroup>
              <SelectSeparator />
            </>
          ) : null}

          <SelectGroup>
            <SelectLabel>Built-in Fonts</SelectLabel>
            {builtInFonts.map((font) => (
              <SelectItem key={font.family} value={font.family}>
                <span
                  style={{
                    fontFamily: resolvePreviewFontFamily(font.family),
                  }}
                >
                  {font.family}
                </span>
              </SelectItem>
            ))}
          </SelectGroup>

          {onUploadFont ? (
            <>
              <SelectSeparator />
              <SelectGroup>
                <SelectItem
                  value={UPLOAD_FONT_ACTION_VALUE}
                  className="font-heading text-foreground"
                >
                  <UploadIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Upload custom font (.ttf / .woff2)…</span>
                </SelectItem>
              </SelectGroup>
            </>
          ) : null}
        </SelectContent>
      </Select>

      {/* Custom Font Upload & Management Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(nextOpen) => {
          setDialogOpen(nextOpen);
          if (!nextOpen) {
            setLocalError(null);
            setUploadNotice(null);
            onClearError?.();
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TypeIcon className="size-5" aria-hidden="true" />
              <span>Custom Fonts</span>
            </DialogTitle>
            <DialogDescription>
              Upload a <span className="font-mono font-heading">.ttf</span> or{" "}
              <span className="font-mono font-heading">.woff2</span> font file
              to use across your designs and exports.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUploadSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="custom-font-file">Font File (.ttf or .woff2)</Label>
              <Input
                ref={fileInputRef}
                id="custom-font-file"
                type="file"
                accept=".ttf,.woff2,font/ttf,font/woff2"
                required
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  setLocalError(null);
                  setUploadNotice(null);
                  onClearError?.();
                  if (file && !fontName.trim()) {
                    const stem = file.name.replace(/\.[^.]+$/, "");
                    setFontName(
                      stem.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim(),
                    );
                  }
                }}
                className="h-auto py-1.5 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="custom-font-name">
                Font Display Name (optional)
              </Label>
              <Input
                id="custom-font-name"
                type="text"
                maxLength={100}
                value={fontName}
                disabled={uploading}
                onChange={(e) => setFontName(e.target.value)}
                placeholder="e.g. Great Vibes"
                className="h-9 text-sm"
              />
            </div>

            {displayedError ? (
              <p
                role="alert"
                className="rounded-base border-2 border-border bg-destructive/15 px-3 py-2 text-xs font-heading text-destructive shadow-shadow"
              >
                {displayedError}
              </p>
            ) : null}

            {uploadNotice ? (
              <p
                role="status"
                className="rounded-base border-2 border-border bg-chart-4/30 px-3 py-2 text-xs font-heading text-foreground shadow-shadow"
              >
                {uploadNotice}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="neutral"
                size="sm"
                onClick={() => setDialogOpen(false)}
              >
                Close
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={uploading || !selectedFile}
              >
                <UploadIcon />
                <span>{uploading ? "Uploading..." : "Upload Font"}</span>
              </Button>
            </div>
          </form>

          <Separator />

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-xs uppercase tracking-wider text-foreground/80">
                Your Uploaded Fonts
              </h3>
              <Badge variant="neutral">{customFonts.length}</Badge>
            </div>

            {customFonts.length === 0 ? (
              <p className="rounded-base border-2 border-dashed border-border bg-background/50 px-3 py-4 text-center text-xs text-foreground/75">
                No custom fonts uploaded yet.
              </p>
            ) : (
              <ul className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {customFonts.map((font) => {
                  const isActive = normalizedValue === font.name;
                  const isDeleting = deletingId === font.id;
                  return (
                    <li
                      key={font.id}
                      className="flex items-center justify-between gap-2 rounded-base border-2 border-border bg-background/60 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-sm font-heading text-foreground"
                          style={{
                            fontFamily: resolvePreviewFontFamily(font.name),
                          }}
                        >
                          {font.name}
                        </p>
                        <p className="truncate font-mono text-[11px] text-foreground/65">
                          {font.fileUrl.endsWith(".woff2") ? "WOFF2" : "TTF"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          variant={isActive ? "default" : "neutral"}
                          size="xs"
                          disabled={isDeleting}
                          onClick={() => {
                            onChange(font.name);
                            setDialogOpen(false);
                          }}
                        >
                          {isActive ? (
                            <>
                              <CheckIcon />
                              <span>Active</span>
                            </>
                          ) : (
                            <span>Use</span>
                          )}
                        </Button>
                        {onDeleteFont ? (
                          <Button
                            type="button"
                            variant="destructive"
                            size="icon-xs"
                            disabled={isDeleting}
                            aria-label={`Delete font ${font.name}`}
                            title="Delete font"
                            onClick={() => void handleDelete(font)}
                          >
                            <Trash2Icon />
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
