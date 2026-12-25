"use client";

import { DownloadIcon, FolderArchiveIcon, HistoryIcon } from "lucide-react";
import { useRef, type ChangeEvent } from "react";
import { AddLayerMenu } from "@/components/editor/AddLayerMenu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ExportFormat } from "@/db/schema";

export type EditorSaveStatus =
  | "idle"
  | "dirty"
  | "saving"
  | "saved"
  | "error"
  | "conflict";

export interface EditorToolbarProps {
  title: string;
  canvasWidth: number;
  canvasHeight: number;
  autoSaveActive: boolean;
  saveStatus: EditorSaveStatus;
  exportFormat: ExportFormat;
  exportingSingle: boolean;
  exportDisabled?: boolean;
  exportDisabledReason?: string | null;
  uploadingImage?: boolean;
  onTitleChange: (title: string) => void;
  onAddTextLayer: (type: "placeholder" | "static_text") => void;
  onSelectImageFiles: (files: File[]) => void;
  onExportFormatChange: (format: ExportFormat) => void;
  onExportSingle: () => void;
  onOpenBulkExport: () => void;
  onOpenExportJobs: () => void;
}

function saveBadgeVariant(
  status: EditorSaveStatus,
): "default" | "neutral" | "success" | "warning" | "destructive" {
  switch (status) {
    case "saved":
      return "success";
    case "saving":
      return "default";
    case "dirty":
      return "warning";
    case "conflict":
    case "error":
      return "destructive";
    case "idle":
    default:
      return "neutral";
  }
}

function saveStatusLabel(status: EditorSaveStatus): string | null {
  switch (status) {
    case "saving":
      return "Saving…";
    case "dirty":
      return "Unsaved";
    case "saved":
      return "Saved";
    case "conflict":
      return "Conflict";
    case "error":
      return "Save failed";
    case "idle":
    default:
      return null;
  }
}

/**
 * Top editor toolbar with title input, intrinsic size badge, save status,
 * unified Add Layer dropdown (with hidden image file chooser), and export actions (T017 & T025).
 */
export function EditorToolbar({
  title,
  canvasWidth,
  canvasHeight,
  autoSaveActive,
  saveStatus,
  exportFormat,
  exportingSingle,
  exportDisabled = false,
  exportDisabledReason = null,
  uploadingImage = false,
  onTitleChange,
  onAddTextLayer,
  onSelectImageFiles,
  onExportFormatChange,
  onExportSingle,
  onOpenBulkExport,
  onOpenExportJobs,
}: EditorToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isConflict = saveStatus === "conflict";
  const statusText = autoSaveActive ? saveStatusLabel(saveStatus) : null;

  function handleOpenImageChooser() {
    if (isConflict || uploadingImage) return;
    fileInputRef.current?.click();
  }

  function handleImageInputChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    // Reset value immediately so the same file can be selected again
    event.target.value = "";
    if (files.length > 0) {
      onSelectImageFiles(files);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-secondary-background px-4 py-3 shadow-shadow">
      {/* Hidden multiple image file input triggered by Add Layer -> Image (T025) */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        aria-label="Choose image layer files"
        onChange={handleImageInputChange}
        className="hidden"
      />

      {/* Left: Title, Dimensions, Save Status, Unified Add Layer Menu */}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="text"
          aria-label="Design title"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          disabled={isConflict}
          className="h-9 w-48 font-heading text-sm"
        />

        <Badge variant="neutral" className="font-mono">
          {canvasWidth} × {canvasHeight} px
        </Badge>

        {/* Reserve a fixed-width slot so status text changes never shift the Add Layer button */}
        <div className="flex w-24 shrink-0 items-center justify-center">
          {statusText ? (
            <Badge
              variant={saveBadgeVariant(saveStatus)}
              aria-live="polite"
              className="w-full justify-center"
            >
              {statusText}
            </Badge>
          ) : null}
        </div>

        <div className="shrink-0">
          <AddLayerMenu
            disabled={isConflict}
            uploadingImage={uploadingImage}
            onAddText={onAddTextLayer}
            onAddImage={handleOpenImageChooser}
          />
        </div>
      </div>

      {/* Right: Export Format + Single / Bulk / Export Jobs */}
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={exportFormat}
          onValueChange={(val) => {
            if (val) onExportFormatChange(val as ExportFormat);
          }}
        >
          <SelectTrigger
            aria-label="Export format"
            size="sm"
            className="min-w-36"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="png">PNG (intrinsic px)</SelectItem>
            <SelectItem value="jpeg">JPEG (intrinsic px)</SelectItem>
            <SelectItem value="pdf">PDF (96 DPI)</SelectItem>
          </SelectContent>
        </Select>

        <Button
          type="button"
          size="sm"
          variant="default"
          onClick={onExportSingle}
          disabled={exportingSingle || exportDisabled}
          title={exportDisabledReason ?? undefined}
        >
          <DownloadIcon />
          <span>{exportingSingle ? "Exporting…" : "Export Single"}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant="neutral"
          onClick={onOpenBulkExport}
          disabled={exportDisabled}
          title={exportDisabledReason ?? undefined}
        >
          <FolderArchiveIcon />
          <span>Bulk Export (ZIP)</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant="neutral"
          onClick={onOpenExportJobs}
        >
          <HistoryIcon />
          <span>Export Jobs</span>
        </Button>
      </div>
    </div>
  );
}
