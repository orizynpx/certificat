# Research & Technical Decisions: Editor Revamp

**Branch**: `002-editor-revamp` | **Date**: 2026-12-25 | **Spec**: [spec.md](spec.md)

## Overview

This revamp has four technical pillars: adopt the installed blue neobrutalist design system everywhere, turn the existing element types into a Photoshop-style layer workspace, add file-based image layers with a design-scoped upload lifecycle, and replace the single export paste box with per-placeholder data fields backed by one shared in-memory dataset. The existing persistence, ownership, rendering-parity, auto-save, and export job architecture remains intact.

---

## 1. Visual System and Shared UI Primitives

**Decision**: Treat the already installed blue neobrutalist tokens in `src/app/globals.css` and the shadcn `base-nova` setup (`components.json`, `@base-ui/react`, `class-variance-authority`, `lucide-react`) as the single visual system. Add the missing shadcn primitives required by the revamp (`badge`, `card`, `checkbox`, `dialog`, `dropdown-menu`, `input`, `label`, `select`, `separator`, `tabs`, `textarea`, `tooltip`) under `src/components/ui/`, then normalise them to the neobrutalist token vocabulary (`bg-main`, `bg-secondary-background`, `text-main-foreground`, `border-2 border-border`, `rounded-base`, `shadow-shadow`, translate-on-hover, visible focus rings). Replace hand-written neutral Tailwind controls on every screen with these primitives.

**Rationale**: The blue tokens were added, but only `Button` exists and every screen still uses one-off `neutral-*` styling. Reusing Base UI primitives gives accessible menus, dialogs, selects, and focus management for free; centralising token classes stops future drift and satisfies FR-001 through FR-005.

**Alternatives considered**:

- Keep hand-rolled Tailwind controls and only swap colours. Rejected: no focus-trapping, keyboard menu behaviour, or shared disabled/error states; high regression risk.
- Introduce a second component library. Rejected: contradicts the component library the user installed and adds bundle/maintenance cost.

---

## 2. Unified Layer Model on the Existing Schema

**Decision**: Keep `design_elements` as the single layer table with its existing three `type` values (`placeholder` = Dynamic Text, `static_text` = Static Text, `image` = Image). Add no new layer table, no migration, and no vector or smart-object types. Derive layer presentation metadata in client modules and keep `styles` JSONB extensible for future layer kinds.

**Rationale**: The database is already unified; the UX is not. Reusing `design_elements`, `z_index`, `is_visible`, `is_locked`, and `styles` preserves backward compatibility for saved designs and auto-save while delivering the unified workspace.

**Alternatives considered**:

- Introduce a new `layers` table and data migration. Rejected: no functional gain, extra migration risk, and breaks Principle III's minimal data model.
- Add vector/shape kinds now. Rejected by clarification Q1 (Option A); out of scope for this revamp.

---

## 3. Layer Ordering and Panel Behaviour

**Decision**: Define visual stacking order as ascending `zIndex`, breaking ties by creation order then id. The Layers panel renders the reverse (topmost first). Reordering rewrites contiguous `zIndex` values (`0..n-1`) for the whole list and persists through the existing debounced auto-save. Visibility toggles `isVisible`; lock toggles `isLocked`; deletion removes the layer from the array. Adding a layer places it on top, selects it, and scrolls it into view.

**Rationale**: Contiguous z-index values prevent ambiguous ordering after repeated drag/move operations, and all mutations flow through one `commitElements` path so the existing single-transaction save, conflict detection, and thumbnail generation work unchanged.

**Alternatives considered**:

- Fractional z-index insertion. Rejected: eventually exhausts precision and makes exported order harder to reason about.
- Persisting order only in client state until explicit save. Rejected: violates automatic durable editing and can lose reorders on reload.

Locked layers block pointer drag on the canvas and disable geometry inputs in the inspector until unlocked; visibility only hides rendering/export and never removes the layer row. Hidden layers are omitted from canvas preview, single export, bulk export, and thumbnail rendering (existing renderers already check `isVisible`).

---

## 4. Image Upload Endpoint and Validation

**Decision**: Add `POST /api/designs/{id}/image-assets` (multipart `file`) scoped to a user-owned design. The route authenticates, calls `requireOwnedDesign(id, session.user.id)`, validates the upload, stores the file at `assets/<userId>/<uuid>.<ext>`, inserts an `image_assets` row for lifecycle tracking, and returns `{ asset: { id, fileUrl, storageUrl, width, height, mimeType, originalName } }`.

Validation uses both declared MIME type and byte signatures for PNG/JPEG/WebP, then `sharp(buffer).metadata()` to confirm decodable dimensions. Empty, corrupt, unsupported, or oversized files are rejected before any database row is written. Default per-image size limit is 15 MiB, configurable with `MAX_IMAGE_LAYER_BYTES`; rejection includes a clear message.

**Rationale**: The existing `uploadImageAssetAction` does not verify ownership of a design, relies only on client-supplied MIME type, does not reject corrupt bytes, and is not exposed as an HTTP contract with dimensions for layer sizing. A design-scoped route ties uploads to the owned design and gives the canvas natural dimensions to preserve aspect ratio. Per clarification Q2, uploaded images are attached only to the layer/design where added and are not listed as a reusable library.

**Alternatives considered**:

- Reuse `uploadImageAssetAction` as-is. Rejected: no design scope, weak validation, no markup for lifecycle cleanup, and server actions are a poor fit for file upload responses with dimensions.
- Encode image data as base64 data URLs in `design_elements.content`. Rejected: bloats JSONB and auto-save payloads, risks request-size limits, and conflicts with local storage architecture.

The client renders owned images through the existing authenticated `GET /api/storage/[...key]` route. Legacy `http(s)` image content already saved in designs remains readable as a read-only legacy value; new layers never accept or expose a URL field.

---

## 5. Image Asset Lifecycle and Cleanup

**Decision**: Each successful upload creates a new asset key and only one layer references it. Cleanup runs at two points:

1. **Layer deletion**: inside the auto-save transaction, compare the previous set of image-layer storage keys for the design with the incoming set. Keys no longer referenced by that design (and not referenced by another design of the same user) are deleted from `image_assets` and queued for file unlink after commit.
2. **Design deletion**: keep the existing `deleteDesignAction` orphaned-asset cleanup, which preserves assets shared by another design and removes the rest.

If an upload fails after writing the file, the route unlinks the partial file; if the DB insert fails, it unlinks the file. Failed uploads never create a canvas layer.

**Rationale**: Satisfies FR-022/FR-023 and the clarification that assets are layer-specific while keeping shared-asset safety for any pre-existing data. Running cleanup inside the auto-save transaction ensures a deleted layer and its orphaned asset cannot diverge, and unlinking after commit avoids filesystem actions that cannot roll back.

**Alternatives considered**:

- Leave orphaned files forever. Rejected: unbounded disk growth and fails FR-022.
- Delete the asset row inside the route when a layer is removed. Rejected: the route does not know layer state and would race with auto-save.

---

## 6. Drag-and-Drop Image Layers and Canvas Placement

**Decision**: Canvas drop target handles `dragenter`/`dragover`/`dragleave`/`drop` with a drag-depth counter and a visible "Drop images to add layers" overlay. It accepts only files whose type is PNG/JPEG/WebP (with extension/MIME fallback), ignores non-image files with a readable message, and prevents browser navigation for file drops anywhere in the app while a file drag is active. Image items in the Add Layer dropdown trigger a hidden `<input type="file" accept="image/png,image/jpeg,image/webp" multiple>`; selecting files uses the same upload-and-create pipeline.

For each file: validate client-side quickly (type/size) for immediate feedback, upload, then on success create one image layer. Convert the drop point from viewport coordinates to intrinsic canvas coordinates using the canvas wrapper's `getBoundingClientRect()` and current scale. Initial size fits natural dimensions within 45% of canvas width/height while preserving aspect ratio; center the layer on the drop point and clamp it inside the canvas. Set `objectFit: "contain"`, `zIndex` on top, and store the original filename in optional non-rendering `styles.assetFileName` for the Layers panel label. On upload failure, create no layer and keep existing layers untouched.

**Rationale**: Coordinates stay in intrinsic canvas units (Principle IV), uploads remain private and server-verified, and creating layers only after a 201 prevents broken/ghost layers (FR-023). A shared pipeline for picker and drop avoids two behaviour paths.

**Alternatives considered**:

- Optimistically create a placeholder layer before upload completes. Rejected: leaves failed/broken layers to manage and complicates auto-save/export.
- Position dropped images at the canvas centre. Rejected: does not meet "positioned at the drop location".

---

## 7. Per-Placeholder Dataset State Model

**Decision**: Add a client-only dataset state shared through a `DatasetProvider` context mounted for the open design. Canonical values are stored as `fields: Record<fieldKey, string[]>`, where array index is row index and values are raw cell strings. Placeholder order is derived from placeholder layers in visual stacking order (ascending zIndex, then creation order), unique by exact field key, first occurrence wins. The same order drives entry areas, paste distribution, preview rows, and export serialization.

Each textarea displays its field as a single-column text representation (one value per line). A small `column-codec` encodes/decodes cells: cells containing newlines or quotes are represented with RFC-4180 quoting so embedded newlines survive round-tripping. On paste, the raw clipboard text is intercepted before insertion and handled by the distribution engine; normal typing edits the target field's column via the codec.

State shape:

- `fields`, `fieldTexts`, `orderedFieldKeys`
- `rowIndex` (active preview row, clamped to valid rows)
- `notices` (last distribution summary, including unmatched headers)
- `undoSnapshot` (pre-distribution copy for one-step undo)
- `syncWarning` (placeholder set changed while data existed)
- `previewActive` (derived from complete valid rows)

When placeholder keys change while data exists, preserve values for unchanged keys, clear removed keys, leave new keys empty, set `syncWarning`, and revalidate. Values are never silently reassigned by position to renamed keys.

**Rationale**: Per-field arrays keep row alignment exact and make per-placeholder textareas natural views of the same data. Shared context directly implements clarifications Q3 and Q4: one in-memory dataset for editor preview and export modal, cleared everywhere at once, never persisted across reloads or to the database.

**Alternatives considered**:

- Keep separate raw pasted text and per-field text, re-parsing whichever is active. Rejected: edits in one field would desynchronize other fields and break row alignment.
- Store the dataset in localStorage/IndexedDB. Rejected by clarification Q4; keeps PII in browser storage and could survive reload unexpectedly.
- Server-side dataset persistence. Rejected by Constitution Principle III and FR-037/FR-046.

---

## 8. Paste Parsing and Automatic Column Distribution

**Decision**: Refactor the existing RFC-4180 parser in `src/lib/datasets/parser.ts` to expose a low-level `parseTabularGrid(text, delimiterOption)` returning raw records, detected delimiter, and the normalized text. The existing `parseDatasetText` builds on this so server export parsing and client distribution share quote/escape/embedded-newline handling. Add `src/lib/datasets/distribution.ts` as a pure module used by the dataset reducer.

On paste into field `target`:

1. Parse clipboard text with delimiter auto-detection (comma, tab, pipe; no delimiter = single column). Quoted fields, escaped quotes, and embedded newlines delimit columns/rows correctly.
2. If the result has one column:
   - If its first row's header matches a field key, map to that key.
   - Otherwise, per clarification Q3, replace only the target field with all values from that single column.
3. For two or more columns, replace all placeholder fields as one atomic distribution (with undo snapshot). Determine header mode:
   - Auto: if at least one first-row cell matches a field key (normalized comparison), treat the first row as a header and exclude it from data.
   - File upload may force header on/off via existing controls.
4. Header mapping: match header names to field keys using case-insensitive, trimmed comparison after normalizing runs of non-alphanumeric characters to `_` (e.g. `Recipient Name`, `recipient-name`, `recipient_name` match). Duplicate headers that match keys are rejected as ambiguous.
   - Matched columns fill their fields.
   - Remaining unmatched columns fill the remaining unfilled fields in displayed field order.
   - If unmatched columns outnumber unfilled fields, reject the paste with a blocking error naming the extra columns; existing fields are unchanged (no silent drop).
   - If unmatched columns are fewer than unfilled fields, unfilled fields become empty and validation identifies them. Matched/filled fields are replaced; all fields are cleared first so stale values cannot mix with new rows.
   - A notice names unmatched headers and the fields they filled.
5. Headerless mapping: first column goes to the field where the paste occurred; remaining columns fill the other fields in displayed order (e.g. fields `[A,B,C]`, paste into `B`, columns `x,y,z` → `B=x, A=y, C=z`). If columns exceed fields, reject/preserve existing data; if fewer, clear unfilled fields and validate.
6. Recompute `fieldTexts`, `rowCount`, notices, validation, and reset `rowIndex` to 0 when rows exist. Keep one-step undo until the next distribution/clear. Clear resets everything.

Validation for export/preview requires: all placeholder fields present, each populated field has the same non-zero row count, and all rows have a value for each field (blank cell values are allowed but flagged as warnings; missing field columns or mismatched row counts are blocking errors naming affected fields). Extra columns that cannot be assigned cause the paste to be rejected unchanged with a readable error, so there is never unassigned data hidden in state.

**Rationale**: A pure distribution module makes all tricky cases (quotes, headers, target-order wrapping, mismatch) unit-testable without a browser and reuses the proven parser logic instead of adding another CSV implementation.

**Alternatives considered**:

- Parse pasted text with naive `split(",")`/`split("\n")`. Rejected: breaks quoted commas, escaped quotes, and embedded newlines required by FR-030.
- Distribute silently by position when headers are present. Rejected: violates header-name matching and can misassign values.
- Append pasted rows to existing data. Rejected by clarification Q3.

---

## 9. File Upload Dataset Behaviour

**Decision**: Keep CSV/TXT upload in the export modal (and offer an attach action in the editor Data panel) using the existing delimiter and "first line is header" controls. Reading a file produces raw text; parsing uses `parseTabularGrid` and the same distribution engine with target = first field, applying the same replacement, mismatch, notice, and undo behavior as a multi-column paste. Raw file text and parsed grid stay client-side in memory; starting export serializes the canonical fields, not the original file bytes.

**Rationale**: Satisfies FR-033 without creating a second data path. It also keeps the existing no-placeholder case viable: when there are zero placeholder fields, show an explicit "No dynamic fields" callout and allow upload-only rows for filename tokens and row count, preserving current static bulk-export behaviour (FR-038).

**Alternatives considered**:

- Upload dataset file to the server immediately on selection. Rejected: unnecessary round-trip, creates a server-side dataset concept, and conflicts with in-memory-only data.

---

## 10. Preview, Single Export, and Bulk Export Integration

**Decision**:

- **Preview**: When the shared dataset is valid and has rows, `rowIndex` points to the active row and visible placeholder layers resolve from `fields[fieldKey][rowIndex]`. The canvas shows a stepper ("Row X of N", Previous/Next, disabled at bounds) and the existing rendering path (`measureAndLayoutText`) is used unchanged. If invalid or empty, preview falls back to manual sample values/field labels and the stepper is disabled with visible validation errors.
- **Manual sample values**: Keep sample data for placeholder layers as the fallback preview when no valid dataset exists. Clearing/removing the dataset restores it without changing saved layer definitions.
- **Single export**: If a valid dataset is active, send the active row values as `sampleData`; otherwise send manual sample values. If dataset data exists but is invalid, disable all export actions and direct the user to fix or clear it (FR-036).
- **Bulk export**: The modal displays the shared per-placeholder fields. Starting export serializes the selected row subset to canonical RFC-4180 CSV: header row = placeholder keys in displayed order, one data row per selected row, mapping `{ [key]: key }`, delimiter `comma`, `hasHeaderRow: true`, source `csv`. Submit this as `pasted_text` multipart data to the existing `POST /api/designs/{id}/exports` contract. The server re-parses and re-validates as before; no server dataset storage is introduced. No-placeholder designs use upload-only raw grid serialization with existing filename token behaviour.
- Filename pattern preview and row subset selection operate on the canonical rows, using placeholder keys as tokens.

**Rationale**: Reuses the existing asynchronous ZIP pipeline, server-side validation, and output filename logic unchanged. Canonical CSV removes any mismatch between what the user sees in fields and what the job receives, while preserving row subset support and zero persistence.

**Alternatives considered**:

- Send per-field JSON arrays to the export API. Rejected: requires changing the server contract and validator for no benefit.
- Re-parse each textarea separately on export. Rejected: risks row misalignment and duplicate parsing logic; canonical arrays are the single source of truth.

---

## 11. Testing Strategy

**Decision**:

- **Unit tests (`tests/unit/`)** using `node:test` + `tsx` for pure modules: layer ordering/reorder/defaults, drop placement and aspect-fit geometry, image byte/MIME validation, column codec round-trips, paste distribution (single column, header mapping, partial header, headerless target order, quoted/escaped/embedded newline values, fewer/more columns, undo, clear), dataset validation and canonical CSV serialization, placeholder key reconciliation.
- **Contract tests (`tests/contract/`)** updating/adding checks that the new upload route uses `requireOwnedDesign`/`requireAuth` and that no recipient/dataset persistence tables or writes are introduced; verify canonical serialized CSV is accepted by the existing parser/validator.
- **Integration tests (`tests/integration/`)** for tenant isolation of uploaded assets and for cleanup of unreferenced image assets on layer and design deletion where the existing test harness permits; keep existing ownership/static checks passing.
- **UI verification**: pure logic is covered by tests; visual, keyboard, drag-and-drop, paste, and dialog behaviour is verified with the manual scenarios in `quickstart.md`, plus `npm run lint`, `npx tsc --noEmit`, `npm test`, and a production build. No new browser test framework is added to the dependency tree for this revamp.

**Rationale**: The repository already uses Node's test runner and pure-module testing; most risk lies in parsing/distribution and lifecycle rules, which are best isolated as pure functions. UI libraries for DOM interaction tests are not currently installed and adding them would expand scope without improving coverage of the critical logic.

**Alternatives considered**:

- Add Playwright or Testing Library and build a browser test suite. Deferred: heavier setup and fragile in this environment; manual quickstart plus pure tests cover acceptance paths.

---

## 12. Outstanding Clarifications

None. All design decisions needed for the plan are resolved by this research; the feature specification contains no unresolved clarification markers.
