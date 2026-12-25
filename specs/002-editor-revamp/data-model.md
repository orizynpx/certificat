# Data Model: Editor Revamp — Neobrutalist UI, Unified Layers & Dataset Input

**Branch**: `002-editor-revamp` | **Date**: 2026-12-25

## Overview

No database migration is required. The revamp reuses the existing `design_elements` layer table, its JSONB `styles`, and the existing `image_assets` table for upload lifecycle tracking. Placeholder fields are derived from layers. Dataset input, preview state, and undo state are ephemeral client memory only and are never written to PostgreSQL or browser storage.

```text
users
 └─< designs
       ├─< design_elements   (Dynamic Text | Static Text | Image layers)
       ├─< image_assets      (uploaded files; lifecycle tracking only)
       └─< export_jobs       (existing async ZIP jobs; no recipient rows)

Client memory only (never persisted):
  DatasetState ── fields / rows ── active preview row
               └─ undoSnapshot / notices
```

---

## 1. Persistent Entities

### Layer — `design_elements` (existing)

One editable object on a design. No columns are added.

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | Primary key; new layers get client UUIDs and are upserted by auto-save. |
| `design_id` | uuid | Owner design; cascade delete. |
| `type` | `placeholder` \| `static_text` \| `image` | The three supported layer kinds: Dynamic Text, Static Text, Image. |
| `field_key` | text, nullable | Required for `placeholder`; unique per design by convention (enforced by UI). Multiple layers may share a key. Ignored for other types. |
| `content` | text, nullable | Static text for `static_text`; storage key (`assets/<userId>/<uuid>.<ext>`) for uploaded `image` layers. `NULL` for `placeholder`. Legacy `http(s)` image content may remain readable but is never created by the new UI. |
| `pos_x`, `pos_y`, `width`, `height` | real | Intrinsic canvas pixel units (Principle IV). |
| `rotation` | real | Degrees; default `0`. |
| `z_index` | integer | Stacking order, ascending = bottom to top. Kept contiguous `0..n-1` by the client after add/reorder/delete. |
| `is_locked` | boolean | Blocks direct canvas manipulation and geometry inspector edits while locked. |
| `is_visible` | boolean | `false` omits the layer from preview, thumbnails, and exports while keeping it listed and saved. |
| `styles` | jsonb `DesignElementStyles` | Presentation settings; see below. |
| `created_at`, `updated_at` | timestamp | Existing ordering tiebreaker and audit fields. |

**Layer kind labels shown to users**: `placeholder` → "Dynamic Text", `static_text` → "Static Text", `image` → "Image".

**`DesignElementStyles` additions (JSONB only, no migration)**:

- `assetFileName?: string` — original uploaded filename used as the readable Layers-panel label for image layers; ignored by renderers.
- Existing fields remain authoritative for presentation: text typography/alignment/overflow, `opacity`, `objectFit` (`contain` \| `cover` \| `fill`).

**Derived layer identifier** (not stored):

- Dynamic Text: `Dynamic · {fieldKey}` or `Dynamic · {unassigned}` when key is empty.
- Static Text: `Static · "{first 24 chars of content}"` or `Static text`.
- Image: `Image · {assetFileName}` or `Image layer`.

**Validation and invariants**:

- `width > 0`, `height > 0`; geometry finite.
- `field_key` trimmed; empty keys are allowed while editing but excluded from placeholder field lists, preview bindings, and export mapping; the inspector shows an inline warning.
- `image` layer `content` must be an owned `assets/<userId>/...` storage key for newly created layers; auto-save already enforces ownership with `assertStorageKeyOwnership`.
- Deleting a layer removes it from the auto-save payload; server deletes it in the same transaction.
- Reordering rewrites `zIndex` deterministically across all layers.

### Placeholder Field — derived from layers

A unique dynamic field key referenced by one or more `placeholder` layers.

| Aspect | Rule |
|---|---|
| Source | Non-empty trimmed `field_key` values of `placeholder` layers. |
| Ordering | Layers sorted ascending by `zIndex`, tie-break `createdAt` then `id`; unique keys in first-occurrence order. This is the "displayed order" for entry areas, distribution, and export. |
| Uniqueness | One entry area and one column per key even when multiple layers share it. |
| Lifecycle | Adding/removing/renaming a placeholder key reconciles dataset state: values preserved for unchanged keys, removed keys cleared, new keys empty, warning shown. |
| No fields | When empty, dataset UI shows "No dynamic fields" and export falls back to upload-only rows for filename tokens/row count. |

### Image Asset — `image_assets` (existing)

One uploaded image file owned by a user, created by `POST /api/designs/{id}/image-assets`.

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | Primary key, returned in upload response. |
| `user_id` | text | Owner; cascade delete with user. |
| `file_url` | text | Storage key `assets/<userId>/<uuid>.<ext>`; stored in the image layer's `content`. |
| `created_at` | timestamp | Existing. |

**File constraints**: PNG, JPEG, or WebP; non-empty; bytes must match format signature and decode with `sharp`; size ≤ `MAX_IMAGE_LAYER_BYTES` (default 15 MiB). One asset belongs to one uploaded layer and is not listed for reuse across designs. The row is deleted and the file unlinked when no longer referenced by any of the owner's designs.

### Export Job — `export_jobs` (existing, unchanged)

Bulk export continues to receive only a serialized in-memory dataset text in the request body or multipart form. No recipient fields or dataset columns are added to `export_jobs` or any other table. `total_count` and progress counters remain as-is.

---

## 2. Ephemeral Client Entities

### Dataset State — `DatasetState` (in-memory, React context)

Shared for the open design between the editor Data panel and the export modal; recreated empty on page reload.

| Field | Type | Notes |
|---|---|---|
| `orderedFieldKeys` | `string[]` | Synced from current placeholder order. |
| `fields` | `Record<string, string[]>` | Canonical column values per field. Index = row index. |
| `fieldTexts` | `Record<string, string>` | Textarea content per field, derived via column codec and updated on manual edit. |
| `rowIndex` | `number` | Active preview row, clamped to `[0, rowCount - 1]`. |
| `notices` | `DatasetNotice[]` | Readable messages from last distribution (e.g., unmatched headers and where they went). |
| `undoSnapshot` | `DatasetSnapshot \| null` | Previous fields/texts/notices/rowIndex for one-step undo after a paste or upload distribution. Cleared on undo, clear, or next distribution. |
| `distributionError` | `string \| null` | Set when a paste or upload is rejected/unreadable (e.g., too many columns). Blocks preview/export until the next successful distribution/upload or Clear. |
| `syncWarning` | `string \| null` | Shown when placeholder keys changed while data existed. |
| `manualSampleData` | `Record<string, string>` | Existing manual sample values; remains preview fallback and is not part of export dataset. |
| `fallbackGrid` | `{ headers: string[]; rows: string[][] } \| null` | Upload-only raw grid used when there are zero placeholder fields. |

### Dataset Column Codec

Textarea representation of one field column, one value per row:

- Ordinary values are written one per line (no separator needed inside a value, so commas are literal).
- A value containing a newline or a double quote is wrapped in double quotes with internal quotes doubled (`"` → `""`), allowing multiline cells to round-trip.
- A final trailing newline is ignored (does not create an empty row); internal blank lines represent empty-string cells.
- Manual edits decode the textarea into `string[]` and immediately update `fields`, row count, validation, preview, and export eligibility.

### Dataset Validation State (derived)

```ts
interface DatasetValidation {
  valid: boolean;
  rowCount: number;
  errors: Array<{ code: string; message: string; fieldKey?: string }>;
  warnings: Array<{ code: string; message: string; fieldKey?: string; rowIndex?: number }>;
}
```

Blocking errors:

- No placeholder fields in upload-only mode: none (grid valid if rows exist and headers are consistent).
- With placeholder fields: a required field has no column/entry area values (empty), columns have unequal row counts, `distributionError` is set from a rejected/unreadable paste or upload (even though prior field data was preserved), or required selected rows are zero in the export flow.
- Verification that selected rows count > 0 in export flow.

Warnings: empty cells, unmatched headers, placeholder-set sync changes, legacy image URL layers.

### Preview State (derived)

| Aspect | Rule |
|---|---|
| Active | `validation.valid && rowCount > 0 && orderedFieldKeys.length > 0`. |
| Row resolution | For each placeholder layer, display `fields[fieldKey][rowIndex]`; layers sharing a key show the same value. |
| Inactive/empty/invalid | Fall back to `manualSampleData[fieldKey] ?? "{fieldKey}"`. |
| Stepper | Displays `Row {rowIndex + 1} of {rowCount}`, Previous disabled at 0, Next disabled at `rowCount - 1`. |
| Layout | Uses the existing shared `measureAndLayoutText` and canvas rendering path; no separate measurement logic. |
| Clear/remove | Resets dataset state, row index, notices, undo; preview returns to manual sample values; saved `design_elements` unchanged. |

### Distribution Result (pure function output)

```ts
interface DistributionResult {
  ok: boolean;
  fields?: Record<string, string[]>;
  notices: DatasetNotice[];
  error?: string;
  replacedAllFields: boolean;
  snapshotBefore?: DatasetSnapshot;
}
```

The reducer applies `fields` only when `ok === true`; errors leave all field values untouched and surface `error`.

---

## 3. State Transitions

### Layer lifecycle

```text
[new layer] -> selected + top zIndex -> commit -> debounced auto-save (1.5s)
selected -> reorder -> contiguous zIndex rewrite -> commit -> auto-save
visible <-> hidden (isVisible) -> commit -> auto-save (hidden omitted from render/export)
unlocked <-> locked (isLocked) -> commit -> auto-save (locked blocks canvas drag/geometry)
layer deleted -> commit -> auto-save -> unused image asset row/file cleanup
```

### Image layer creation

```text
choose Image in Add Layer or drop file(s) on canvas
  -> client pre-check type/size
  -> POST /api/designs/{id}/image-assets
       -> 4xx/5xx: show error, no layer created
       -> 201: create image layer from fileUrl + natural dimensions + drop point
  -> select layer, commit, auto-save
```

### Dataset entry lifecycle

```text
empty -> paste/file upload -> distribution
   ok -> fields replaced (target/all), rowIndex=0, distributionError=null, undoSnapshot=previous, validate
   reject -> fields unchanged, distributionError=error (blocks preview/export), undo unchanged
fields -> manual edit -> decode target column, validate, preview updates
fields -> row stepper -> rowIndex +/- only (no saved design change)
fields -> undo -> restore undoSnapshot, validate
fields -> clear/detach -> empty state, preview falls back to sample values
placeholder keys change -> reconcile fields + syncWarning, validate
export start -> serialize selected rows to canonical CSV (in-memory) -> existing API
page reload -> dataset state gone (not persisted)
```

---

## 4. Canonical Export Serialization

For a valid dataset with placeholder keys `K1..Kn` and selected row indices:

1. Row set = selected rows in original order; default all rows.
2. Emit RFC-4180 CSV:
   - Header: `K1,K2,...,Kn` (quoted when needed).
   - Each row: `fields[K1][i], fields[K2][i], ..., fields[Kn][i]`, quoting values containing commas, quotes, or newlines and doubling quotes.
3. Submit to `POST /api/designs/{id}/exports` as `pasted_text` with `delimiter=comma`, `has_header_row=true`, `column_mapping={K1:K1,...,Kn:Kn}`, `format`, `filename_pattern`, and optional `row_indices`.
4. Server re-parses with the shared parser and validates with existing `validateDataset`; no special case needed.

For zero-placeholder designs, serialize the upload-only `fallbackGrid` in its original column order with its original headers so filename tokens continue to work.

---

## 5. Persistence and Privacy Guarantees

- `design_elements` stores only layer definitions (including the image file key); it never stores recipient rows.
- `image_assets` stores only uploaded design image ownership references.
- No datasets/recipients tables are added. No dataset values, pasted text, notices, or preview rows are sent anywhere except the existing export API at export time and are not written to the database.
- Dataset state lives only in React memory and is discarded on reload, navigation, or clear.
- Removed/renamed placeholder keys cannot silently remap existing values; mismatches block export and identify affected fields.
