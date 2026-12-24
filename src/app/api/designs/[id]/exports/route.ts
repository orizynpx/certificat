import { NextResponse } from "next/server";
import type { ExportFormat } from "@/db/schema";
import type {
  DatasetSourceType,
  DelimiterOption,
} from "@/lib/datasets/parser";
import { startBulkExportAction } from "@/server/actions/export-bulk";

const ALLOWED_FILE_EXTENSIONS = new Set([".csv", ".txt"]);
const VALID_DELIMITERS = new Set<DelimiterOption>([
  "auto",
  "comma",
  "tab",
  "pipe",
  "none",
]);

function parseJsonField<T>(raw: FormDataEntryValue | null, fieldName: string): T {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error(`${fieldName} is required.`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(`${fieldName} must be valid JSON.`);
  }
}

function detectFileSource(filename: string): "csv" | "txt" | null {
  const dot = filename.lastIndexOf(".");
  const ext = dot >= 0 ? filename.slice(dot).toLowerCase() : "";
  if (!ALLOWED_FILE_EXTENSIONS.has(ext)) return null;
  return ext === ".csv" ? "csv" : "txt";
}

/**
 * Starts an asynchronous bulk ZIP export job from an ephemeral CSV/TXT upload
 * or pasted text dataset.
 * Contract: `POST /api/designs/{id}/exports` -> 202 Accepted (`contracts/api-spec.md`).
 */
export async function POST(
  request: Request,
  context: RouteContext<"/api/designs/[id]/exports">,
) {
  try {
    const { id: designId } = await context.params;
    const contentType = request.headers.get("content-type") ?? "";

    let format: ExportFormat;
    let filenamePattern: string | undefined;
    let rawDatasetText: string;
    let source: DatasetSourceType;
    let delimiter: DelimiterOption = "auto";
    let hasHeaderRow: boolean | undefined;
    let columnMapping: Record<string, string> = {};
    let rowIndices: number[] | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();

      const rawFormat = formData.get("format");
      format = (typeof rawFormat === "string" ? rawFormat : "png") as ExportFormat;

      const rawPattern = formData.get("filename_pattern");
      if (typeof rawPattern === "string" && rawPattern.trim().length > 0) {
        filenamePattern = rawPattern.trim();
      }

      const rawDelimiter = formData.get("delimiter");
      if (
        typeof rawDelimiter === "string" &&
        VALID_DELIMITERS.has(rawDelimiter as DelimiterOption)
      ) {
        delimiter = rawDelimiter as DelimiterOption;
      }

      const rawHasHeader = formData.get("has_header_row");
      if (typeof rawHasHeader === "string") {
        hasHeaderRow = rawHasHeader === "true";
      }

      const rawMapping = formData.get("column_mapping");
      if (typeof rawMapping === "string" && rawMapping.trim().length > 0) {
        try {
          columnMapping = parseJsonField<Record<string, string>>(
            rawMapping,
            "column_mapping",
          );
        } catch (err) {
          return NextResponse.json(
            { error: err instanceof Error ? err.message : "Invalid column_mapping." },
            { status: 400 },
          );
        }
      }

      const rawIndices = formData.get("row_indices");
      if (typeof rawIndices === "string" && rawIndices.trim().length > 0) {
        try {
          const parsedIndices = parseJsonField<unknown>(
            rawIndices,
            "row_indices",
          );
          if (!Array.isArray(parsedIndices)) {
            return NextResponse.json(
              { error: "row_indices must be a JSON array of row indices." },
              { status: 400 },
            );
          }
          rowIndices = parsedIndices as number[];
        } catch (err) {
          return NextResponse.json(
            { error: err instanceof Error ? err.message : "Invalid row_indices." },
            { status: 400 },
          );
        }
      }

      const datasetFile = formData.get("dataset_file");
      const pastedText = formData.get("pasted_text");

      if (datasetFile instanceof File && datasetFile.size > 0) {
        const detectedSource = detectFileSource(datasetFile.name);
        if (!detectedSource) {
          return NextResponse.json(
            {
              error:
                "Unsupported dataset file type. Upload a .csv or .txt file.",
            },
            { status: 400 },
          );
        }
        source = detectedSource;
        rawDatasetText = await datasetFile.text();
      } else if (typeof pastedText === "string" && pastedText.trim().length > 0) {
        source = "paste";
        rawDatasetText = pastedText;
      } else {
        return NextResponse.json(
          {
            error:
              "Provide either a non-empty dataset_file (.csv/.txt) or pasted_text.",
          },
          { status: 400 },
        );
      }
    } else {
      const body = (await request.json().catch(() => null)) as {
        format?: ExportFormat;
        filename_pattern?: string;
        pasted_text?: string;
        raw_dataset_text?: string;
        source?: DatasetSourceType;
        delimiter?: DelimiterOption;
        has_header_row?: boolean;
        column_mapping?: Record<string, string>;
        row_indices?: number[];
      } | null;

      if (!body) {
        return NextResponse.json(
          { error: "Invalid request payload." },
          { status: 400 },
        );
      }

      format = body.format ?? "png";
      filenamePattern = body.filename_pattern;
      rawDatasetText = body.pasted_text ?? body.raw_dataset_text ?? "";
      source = body.source ?? "paste";
      delimiter =
        body.delimiter && VALID_DELIMITERS.has(body.delimiter)
          ? body.delimiter
          : "auto";
      hasHeaderRow = body.has_header_row;
      columnMapping = body.column_mapping ?? {};
      rowIndices = body.row_indices;
    }

    const result = await startBulkExportAction({
      designId,
      format,
      filenamePattern,
      rawDatasetText,
      source,
      delimiter,
      hasHeaderRow,
      columnMapping,
      rowIndices,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          issues: result.issues,
        },
        { status: result.status },
      );
    }

    return NextResponse.json(
      {
        job_id: result.jobId,
        status: result.jobStatus,
        total_count: result.totalCount,
        expires_at: result.expiresAt,
      },
      { status: 202 },
    );
  } catch (error) {
    console.error("[POST /api/designs/[id]/exports] Failed:", error);
    return NextResponse.json(
      { error: "Failed to start bulk export job." },
      { status: 500 },
    );
  }
}
