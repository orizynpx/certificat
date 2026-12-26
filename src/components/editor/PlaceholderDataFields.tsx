"use client";

import {
  AlertCircleIcon,
  AlertTriangleIcon,
  InfoIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react";
import type { ClipboardEvent } from "react";
import { useDataset } from "@/components/editor/DatasetProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatDisplayRowCount } from "@/lib/datasets/row-count-display";
import { cn } from "@/lib/utils";

export interface PlaceholderDataFieldsProps {
  /** Prefix to keep DOM ids unique across sidebar panel and export modal. */
  idPrefix?: string;
  /** Render textareas in a responsive multi-column grid when space allows (e.g. modal). */
  columns?: 1 | 2;
  /** Show the consolidated blocking-error and warning summary below fields. */
  showValidationSummary?: boolean;
  /** Optional hook invoked after clearing the dataset (e.g. reset row exclusions). */
  onAfterClear?: () => void;
}

/**
 * Per-placeholder dataset entry areas with automatic CSV/delimited paste
 * distribution, per-field errors, notices, one-step undo, and zero-placeholder
 * callout per `contracts/dataset-ui-contract.md` (T034).
 */
export function PlaceholderDataFields({
  idPrefix = "dataset",
  columns = 1,
  showValidationSummary = true,
  onAfterClear,
}: PlaceholderDataFieldsProps) {
  const {
    state,
    validation,
    hasData,
    pasteIntoField,
    setFieldText,
    undoDistribution,
    clearDataset,
  } = useDataset();

  const fieldKeys = state.orderedFieldKeys;

  function handleFieldPaste(
    event: ClipboardEvent<HTMLTextAreaElement>,
    fieldKey: string,
  ) {
    const pasted = event.clipboardData?.getData("text/plain");
    if (typeof pasted !== "string" || pasted.length === 0) {
      return;
    }
    event.preventDefault();
    pasteIntoField(fieldKey, pasted);
  }

  function handleClear() {
    clearDataset();
    onAfterClear?.();
  }

  // Deduplicate identical summary messages (e.g. UNEQUAL_ROW_COUNTS flagged per field)
  const uniqueBlockingErrors = Array.from(
    new Set(validation.errors.map((err) => err.message)),
  );

  // Filter warnings that are not already displayed in dedicated sync/notice banners
  const extraWarnings = validation.warnings.filter(
    (warn) =>
      warn.code !== "SYNC_WARNING" &&
      warn.code !== "UNMATCHED_HEADERS" &&
      warn.code !== "ZERO_PLACEHOLDER_UPLOAD_ONLY",
  );

  return (
    <div className="space-y-3">
      {/* Sync Warning when placeholder layers changed while dataset had data */}
      {state.syncWarning ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-base border-2 border-border bg-chart-3/30 px-3 py-2 text-xs text-foreground"
        >
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>{state.syncWarning}</p>
        </div>
      ) : null}

      {/* Rejected Paste / Upload Error */}
      {state.distributionError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-base border-2 border-destructive bg-destructive/15 px-3 py-2 text-xs text-foreground"
        >
          <AlertCircleIcon
            className="mt-0.5 size-4 shrink-0 text-destructive"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-heading text-destructive">
              Distribution rejected — previous field values were kept
            </p>
            <p>{state.distributionError}</p>
          </div>
        </div>
      ) : null}

      {/* One-Step Undo Banner */}
      {state.undoSnapshot !== null ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-base border-2 border-border bg-main/15 px-3 py-2 text-xs text-foreground"
        >
          <span className="font-base">
            Dataset fields were replaced by your last paste or upload.
          </span>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={undoDistribution}
          >
            <RotateCcwIcon />
            <span>Undo</span>
          </Button>
        </div>
      ) : null}

      {/* Distribution Notices (e.g. unmatched headers filled in displayed order) */}
      {state.notices.length > 0 ? (
        <div
          role="status"
          className="space-y-1 rounded-base border-2 border-border bg-background/80 px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-center gap-1.5 font-heading">
            <InfoIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Distribution notices</span>
          </div>
          <ul className="list-disc space-y-0.5 pl-4">
            {state.notices.map((notice, idx) => (
              <li key={`${notice.code}-${idx}`}>{notice.message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Zero-Placeholder Callout vs Per-Placeholder Textareas */}
      {fieldKeys.length === 0 ? (
        <div className="space-y-1.5 rounded-base border-2 border-dashed border-border bg-background/60 p-3.5 text-xs text-foreground">
          <p className="font-heading">No dynamic fields</p>
          <p className="text-foreground/80">
            This design has no dynamic placeholder fields to populate. You can
            still upload a CSV or delimited TXT file to drive export row count
            and filename tokens.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="neutral">
                {fieldKeys.length}{" "}
                {fieldKeys.length === 1 ? "field" : "fields"}
              </Badge>
              {validation.rowCount > 0 ? (
                <Badge variant={validation.valid ? "success" : "warning"}>
                  {formatDisplayRowCount(validation.rowCount)}{" "}
                  {validation.rowCount === 1 ? "row" : "rows"}
                </Badge>
              ) : null}
            </div>

            {hasData ? (
              <Button
                type="button"
                variant="neutral"
                size="xs"
                onClick={handleClear}
              >
                <Trash2Icon />
                <span>Clear Dataset</span>
              </Button>
            ) : null}
          </div>

          <div
            className={cn(
              "grid grid-cols-1 gap-3",
              columns === 2 && fieldKeys.length > 1 && "sm:grid-cols-2",
            )}
          >
            {fieldKeys.map((fieldKey) => {
              const inputId = `${idPrefix}-field-${fieldKey}`;
              const fieldErrors = validation.errors.filter(
                (err) => err.fieldKey === fieldKey,
              );
              const rowCount = state.fields[fieldKey]?.length ?? 0;

              return (
                <div key={fieldKey} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor={inputId}
                      className="font-mono text-xs font-heading text-foreground"
                    >
                      {`{${fieldKey}}`}
                    </Label>
                    <span className="font-mono text-[11px] text-foreground/70">
                      {formatDisplayRowCount(rowCount)}{" "}
                      {rowCount === 1 ? "row" : "rows"}
                    </span>
                  </div>

                  <p className="text-[11px] text-foreground/75">
                    One value per line — paste CSV to distribute columns
                  </p>

                  <Textarea
                    id={inputId}
                    rows={4}
                    value={state.fieldTexts[fieldKey] ?? ""}
                    aria-invalid={fieldErrors.length > 0}
                    onChange={(e) => setFieldText(fieldKey, e.target.value)}
                    onPaste={(e) => handleFieldPaste(e, fieldKey)}
                    placeholder={`Enter ${fieldKey} values (one per line) or paste CSV...`}
                    className="min-h-24 font-mono text-xs"
                  />

                  {fieldErrors.length > 0 ? (
                    <div
                      role="alert"
                      className="space-y-0.5 text-xs font-medium text-destructive"
                    >
                      {fieldErrors.map((err, idx) => (
                        <p key={`${err.code}-${idx}`}>{err.message}</p>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Consolidated Validation Summary */}
      {showValidationSummary && uniqueBlockingErrors.length > 0 ? (
        <div
          role="alert"
          className="space-y-1 rounded-base border-2 border-destructive bg-destructive/15 px-3 py-2.5 text-xs text-foreground"
        >
          <p className="font-heading text-destructive">
            Fix these issues before exporting:
          </p>
          <ul className="list-disc space-y-0.5 pl-4">
            {uniqueBlockingErrors.map((msg, idx) => (
              <li key={idx}>{msg}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {showValidationSummary && extraWarnings.length > 0 ? (
        <div className="space-y-1 rounded-base border-2 border-border bg-chart-3/30 px-3 py-2 text-xs text-foreground">
          <p className="font-heading">Warnings:</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {extraWarnings.map((warn, idx) => (
              <li key={`${warn.code}-${idx}`}>{warn.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
