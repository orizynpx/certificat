"use client";

import {
  FileSpreadsheetIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { useDataset } from "@/components/editor/DatasetProvider";
import { PlaceholderDataFields } from "@/components/editor/PlaceholderDataFields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import type { DelimiterOption } from "@/lib/datasets/parser";
import { formatDisplayRowCount } from "@/lib/datasets/row-count-display";

const DELIMITER_OPTIONS: Array<{ value: DelimiterOption; label: string }> = [
  { value: "auto", label: "Auto-detect" },
  { value: "comma", label: "Comma (,)" },
  { value: "tab", label: "Tab (\\t)" },
  { value: "pipe", label: "Pipe (|)" },
  { value: "none", label: "Single column (none)" },
];

export interface DatasetFileUploadControlsProps {
  idPrefix?: string;
  onAfterUploadOrClear?: () => void;
}

/**
 * Shared CSV / delimited TXT upload controls with delimiter selection,
 * "First line is header" toggle, and retained raw file re-parsing.
 * Used by both `DatasetPanel` and `ExportModal` over the same `DatasetProvider`.
 */
export function DatasetFileUploadControls({
  idPrefix = "dataset-upload",
  onAfterUploadOrClear,
}: DatasetFileUploadControlsProps) {
  const {
    state,
    hasData,
    uploadFileText,
    updateUploadOptions,
    clearDataset,
  } = useDataset();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [preferredDelimiter, setPreferredDelimiter] =
    useState<DelimiterOption>("auto");
  const [preferredHasHeader, setPreferredHasHeader] = useState<boolean>(true);
  const [fileError, setFileError] = useState<string | null>(null);

  const activeDelimiter = state.uploadedFile?.delimiter ?? preferredDelimiter;
  const activeHasHeader = state.uploadedFile?.hasHeaderRow ?? preferredHasHeader;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setFileError(null);
    const file = event.target.files?.[0] ?? null;
    // Reset input immediately so the same file can be re-selected
    event.target.value = "";
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".csv") && !lowerName.endsWith(".txt")) {
      setFileError(
        "Unsupported file type. Upload a .csv or delimited .txt file.",
      );
      return;
    }

    if (file.size === 0) {
      setFileError("The selected file is empty.");
      return;
    }

    try {
      const text = await file.text();
      if (text.trim().length === 0) {
        setFileError("The selected file contains only blank lines.");
        return;
      }

      uploadFileText({
        name: file.name,
        rawText: text,
        source: lowerName.endsWith(".csv") ? "csv" : "txt",
        delimiter: activeDelimiter,
        hasHeaderRow: activeHasHeader,
      });
      onAfterUploadOrClear?.();
    } catch {
      setFileError("Could not read the selected file.");
    }
  }

  function handleDelimiterChange(nextDelimiter: DelimiterOption) {
    setPreferredDelimiter(nextDelimiter);
    if (state.uploadedFile) {
      updateUploadOptions(nextDelimiter, activeHasHeader);
      onAfterUploadOrClear?.();
    }
  }

  function handleHeaderToggle(checked: boolean) {
    setPreferredHasHeader(checked);
    if (state.uploadedFile) {
      updateUploadOptions(activeDelimiter, checked);
      onAfterUploadOrClear?.();
    }
  }

  function handleClear() {
    setFileError(null);
    clearDataset();
    onAfterUploadOrClear?.();
  }

  return (
    <div className="space-y-3 rounded-base border-2 border-border bg-background/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-heading text-xs text-foreground">
          <FileSpreadsheetIcon className="size-4 shrink-0" aria-hidden="true" />
          <span>Upload CSV or delimited TXT</span>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            id={`${idPrefix}-file-input`}
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <Button
            type="button"
            variant="default"
            size="xs"
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadIcon />
            <span>Choose File</span>
          </Button>
          {hasData || state.uploadedFile ? (
            <Button
              type="button"
              variant="neutral"
              size="xs"
              onClick={handleClear}
              title="Clear uploaded file and dataset rows"
            >
              <Trash2Icon />
              <span>Remove</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Delimiter & Header Option Controls */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Label
            htmlFor={`${idPrefix}-delimiter`}
            className="text-xs font-base text-foreground/80"
          >
            Delimiter
          </Label>
          <Select
            value={activeDelimiter}
            onValueChange={(val) => {
              if (val) handleDelimiterChange(val as DelimiterOption);
            }}
          >
            <SelectTrigger
              id={`${idPrefix}-delimiter`}
              aria-label="Dataset delimiter"
              size="sm"
              className="min-w-36"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DELIMITER_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <label
          htmlFor={`${idPrefix}-has-header`}
          className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
        >
          <Checkbox
            id={`${idPrefix}-has-header`}
            checked={activeHasHeader}
            onCheckedChange={(checked) => handleHeaderToggle(Boolean(checked))}
          />
          <span>First line is header</span>
        </label>
      </div>

      {state.uploadedFile ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-foreground/80">
          <Badge variant="neutral" className="font-mono">
            {state.uploadedFile.name}
          </Badge>
          <span>
            Changing delimiter or header option re-parses this file
            automatically.
          </span>
        </div>
      ) : null}

      {fileError ? (
        <p
          role="alert"
          className="rounded-base border-2 border-destructive bg-destructive/15 px-2.5 py-1.5 text-xs font-medium text-destructive"
        >
          {fileError}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Editor Data sidebar panel sharing the in-memory `DatasetProvider` state
 * with Bulk Export (T035). Exposes CSV/TXT upload, per-placeholder fields,
 * validation summary, clear control, and manual sample fallback inputs.
 */
export function DatasetPanel() {
  const { state, setManualSampleValue } = useDataset();

  return (
    <div className="space-y-4">
      <p className="text-xs text-foreground/80">
        Enter values per placeholder field or upload a CSV/TXT file. Dataset
        values stay in browser memory only and are never saved to the database.
      </p>

      <DatasetFileUploadControls idPrefix="panel-upload" />

      <PlaceholderDataFields idPrefix="panel" columns={1} />

      {/* Zero-placeholder fallback grid summary */}
      {state.orderedFieldKeys.length === 0 && state.fallbackGrid ? (
        <div className="flex flex-wrap items-center gap-2 rounded-base border-2 border-border bg-chart-4/20 px-3 py-2 text-xs text-foreground">
          <Badge variant="success">
            {formatDisplayRowCount(state.fallbackGrid.rows.length)}{" "}
            {state.fallbackGrid.rows.length === 1 ? "row" : "rows"} loaded
          </Badge>
          <span>
            Columns:{" "}
            <span className="font-mono">
              {state.fallbackGrid.headers.join(", ")}
            </span>
          </span>
        </div>
      ) : null}

      {/* Manual Sample Fallback Preview Values */}
      {state.orderedFieldKeys.length > 0 ? (
        <>
          <Separator />
          <div className="space-y-2.5">
            <div>
              <h3 className="font-heading text-xs uppercase tracking-wider text-foreground/80">
                Sample Preview Fallback
              </h3>
              <p className="mt-0.5 text-[11px] text-foreground/75">
                Shown on canvas and used for Single Export when no dataset is
                loaded.
              </p>
            </div>

            <div className="space-y-2">
              {state.orderedFieldKeys.map((key) => (
                <div key={key} className="space-y-1">
                  <Label
                    htmlFor={`manual-sample-${key}`}
                    className="font-mono text-xs text-foreground/85"
                  >
                    {`{${key}}`}
                  </Label>
                  <Input
                    id={`manual-sample-${key}`}
                    type="text"
                    value={state.manualSampleData[key] ?? ""}
                    onChange={(e) => setManualSampleValue(key, e.target.value)}
                    placeholder={`Sample for ${key}`}
                    className="h-8 px-2 text-xs"
                  />
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
