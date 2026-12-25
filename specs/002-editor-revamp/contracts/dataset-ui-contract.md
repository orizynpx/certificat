# Contract: Per-Placeholder Dataset and Preview UI

**Feature**: `002-editor-revamp` | **Date**: 2026-12-25

## Shared State Boundary

`DatasetProvider` (client context) wraps the editor workspace for one open design. Both the editor's **Data** panel and the **Bulk Export (ZIP)** modal consume the same context and pure reducer from `src/lib/datasets/dataset-state.ts` / `distribution.ts`.

- State is in-memory React state only: not saved to PostgreSQL, not saved to cookies/localStorage/IndexedDB, not restored after reload.
- `orderedFieldKeys` is supplied by the editor from current placeholder layers in visual order (ascending zIndex, creation tie-break), unique by trimmed exact key, first occurrence wins.
- Clearing/removing the dataset from either location clears it for both locations and resets preview to manual sample data.

## Per-Placeholder Entry Areas

When there are `N > 0` unique placeholder fields, the paste-data view renders exactly `N` labeled textareas in displayed field order:

- Label: `{fieldKey}` (monospace) with helper text "One value per line — paste CSV to distribute columns".
- Value: `fieldTexts[fieldKey]`, representing that field's column (one value per row, with RFC-4180 quoting when a value contains a newline or quote).
- Each textarea shows its own field-specific validation error directly beneath it, and a summary error list appears above the export action.
- Multiple layers sharing a field key produce one textarea; preview and export apply its value to every layer with that key.
- With zero placeholder fields, no textarea is rendered; a clear callout says the design has no dynamic fields to populate and explains that CSV/TXT upload can still drive row count and filename tokens.

## Paste Handling

Every textarea intercepts `onPaste` for `text/plain`:

1. Parsing uses auto delimiter detection among comma, tab, pipe, and RFC-4180 quoting/escaped quotes/embedded newlines (shared parser).
2. **Single column** (including headerless plain lines): replace only the target field's column, unless the first row is a header naming a placeholder key, in which case replace that named field. If the target field was empty this is a normal fill; undo is still available.
3. **Multi-column**: replace all placeholder fields atomically (clear old values first so rows cannot mix), push one undo snapshot, and set `rowIndex = 0`.
   - **Header mode**: enabled automatically if any first-row cell matches a placeholder key (case-insensitive, trimmed, non-alphanumeric runs normalized to `_`); upload controls can force header on/off. Header row is not data.
   - Matched columns fill matching fields. Remaining columns fill remaining unfilled fields in displayed order.
   - If unmatched columns exceed unfilled fields, reject the paste, show an error naming the extra columns, and leave all field values/undo unchanged.
   - If fewer unmatched columns than unfilled fields, those fields become empty and blocking validation names them.
   - A notice lists unmatched header names and the fields they filled.
   - **Headerless mode**: first column fills the target field; remaining columns fill the other fields in displayed order (excluding the target), preserving column order. More columns than fields is rejected with all values unchanged; fewer leaves remaining fields empty and blocking.
4. On success, update `fields`, `fieldTexts`, validation, preview availability, row count, and notices. `fieldTexts` for every affected field is regenerated from canonical values so stale text cannot linger.
5. Undo restores the snapshot (fields, texts, notices, rowIndex, validation derived) and is available until the next distribution/clear. A visible banner states what was replaced and includes an Undo button.
6. Manual typing in a textarea decodes that column via the codec and updates the same state immediately; it does not trigger redistribution.

## File Upload

Export modal (and editor Data panel) exposes "Upload CSV or delimited TXT" with existing controls:

- Delimiter select: Auto-detect, Comma, Tab, Pipe, Single column (none).
- Checkbox: "First line is header" (default on for files).
- Accepted extensions: `.csv`, `.txt`; empty/unsupported files show a clear error and leave data unchanged.
- File is read as text in the browser, then passed through the same distribution engine as a multi-column paste targeting the first field, respecting the selected delimiter/header controls. Changing delimiter/header controls re-parses the retained raw file text and redistributes (with an undo snapshot).
- Uploading replaces affected fields with the single same notice/undo/mismatch semantics.

## Validation

Displayed in both the Data panel and export modal via shared derived validation:

- Blocking errors identify fields/rows: unequal row counts (`Field X has 3 rows; field Y has 2`), empty/missing field columns, parse/unreadable input, an unresolved rejected paste/upload error (`distributionError`, which blocks preview/export even though prior field data was preserved), and zero selectable rows in export.
- Warnings identify empty cells, unmatched headers, placeholder set changes while data existed, and zero-placeholder upload-only notes.
- Export buttons (single and bulk) are disabled whenever any dataset data exists and blocking errors are present; a message directs the user to fix or clear the dataset. With no dataset data, single sample export remains available.
- Blank final newline is ignored; internal blank lines are empty cells (warning, not a dropped row). Row alignment is never silently truncated, padded, or reordered.

## Editor Preview

- Data panel shows placeholder textareas (same component), row stepper, attach/upload control, clear control, and notices.
- When dataset state is valid with `rowCount > 0`, canvas container displays "Row X of N" with Previous/Next buttons and uses the active row for all placeholder layers simultaneously.
- Previous is disabled at row 1, Next at row N; clicking updates all layers and the indicator immediately without touching saved elements.
- When invalid/empty, preview falls back to manual sample values and the stepper is disabled while errors are shown.
- Removing/clearing the dataset returns canvas preview to manual sample values and leaves saved placeholder definitions/content untouched.
- Adding/removing/renaming placeholder layers while data exists reconciles fields and shows a warning; no positional remapping of old values to renamed fields.

## Export Integration

- Opening Bulk Export shows the shared fields pre-populated; editing in the modal updates editor preview and vice versa.
- On "Export as ZIP", the client serializes selected rows to canonical CSV (headers = field keys, one row per selected row, existing filename pattern tokens use keys), keeps zero placeholder designs on upload-only grid serialization, and submits the existing `POST /api/designs/{id}/exports` multipart contract (`pasted_text`, `delimiter=comma`, `has_header_row=true`, `column_mapping`, optional `row_indices`, `format`, `filename_pattern`).
- Existing row subset checkboxes, format choice, filename pattern/sample preview, async job polling, progress, and ZIP download remain.
- Single export sends the active valid preview row as `sampleData` (fallback: manual sample data). Dataset data is never included in design saves.
- On export completion, failure, cancellation, or modal close, recipient values remain only in the current page's client memory until cleared/reload and are never persisted in database tables.
