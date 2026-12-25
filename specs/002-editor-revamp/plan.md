# Implementation Plan: Editor Revamp — Neobrutalist UI, Unified Layers & Dataset Input

**Branch**: `002-editor-revamp` | **Date**: 2026-12-25 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/002-editor-revamp/spec.md`

## Summary

Revamp CertifiCat's UX in four coordinated workstreams without changing the self-hosted architecture or adding persistence:

1. **Blue neobrutalist design system everywhere** — promote the installed blue tokens and shadcn `base-nova` primitives into a complete shared component set, then restyle every page, modal, dialog, empty/error/loading state, and form control.
2. **Unified Photoshop-style layers workspace** — keep the existing `design_elements` table but expose all objects through one **Add Layer** menu, a Layers panel (select, reorder, hide/show, lock/unlock, delete), and a kind-aware inspector.
3. **File-based image layers** — remove all image URL inputs; add a design-scoped image upload API, file chooser from the Image menu item, and canvas drag-and-drop placement. Uploaded images are private to the owner, attach to the created layer, and are cleaned up when no longer referenced.
4. **Per-placeholder dataset entry with automatic distribution** — replace the export modal's single paste box and column-mapping table with one entry area per unique placeholder field, backed by a shared in-memory dataset context used by both editor preview and export. Pasting CSV/TSV/pipe-delimited text into any field parses with RFC-4180 rules, maps columns (by matching headers or target/display order), distributes the remaining columns into the other fields, preserves row alignment, validates mismatches, and offers undo. No recipient rows touch PostgreSQL.

A shared row-stepper preview renders active dataset rows on the canvas using the existing `measureAndLayoutText` path, and export reuses the same in-memory data by serializing canonical CSV to the existing async ZIP job API.

## Technical Context

**Language/Version**: TypeScript 5.x, React 19.3, Next.js 16.4.5 (App Router, React Server Components + Client Components), Node.js 20+.

**Primary Dependencies**: `@base-ui/react` 1.10, `class-variance-authority`, `lucide-react`, `tailwindcss` 4 (Turbopack), `tw-animate-css`, `shadcn` CLI/config (`base-nova` style), `sharp` 0.35, `pdf-lib`, `jszip`, `drizzle-orm` 0.45 + `pg`, `better-auth` 1.7.

**Storage**: Existing PostgreSQL via Drizzle for `designs`, `design_elements`, `image_assets`, `export_jobs`, `custom_fonts`; local Docker Named Volume storage (`backgrounds`, `thumbnails`, `fonts`, `assets`, `exports`) via `src/lib/storage.ts`. **No migration is required.** Dataset rows/preview/undo live only in browser memory.

**Testing**: `node:test` + `tsx --test` (`npm test`) for pure unit/contract/integration modules under `tests/{unit,contract,integration}`; `eslint` (`npm run lint`); `npx tsc --noEmit`; production `npm run build`; manual UI verification via `quickstart.md`. No new browser test framework is added.

**Target Platform**: Self-hosted Docker + Docker Compose on Ubuntu 24.04 LTS behind Cloudflare Tunnel; desktop browser primary, narrow viewports must remain usable.

**Project Type**: Full-stack Next.js web application monolith.

**Performance Goals**: Layer auto-save keeps the existing ~1.5 s debounce; typical image upload layout appears within 2 s of drop (SC-004); invalid/unsupported files produce a readable client message within 1 s; preview row stepping updates within 1 s/step (SC-008); all dataset/validation work is synchronous in-memory for typical datasets.

**Constraints**:

- Server-side ownership and data isolation on every owned resource; new upload route must verify design ownership and storage-key ownership (Principle II).
- Zero recipient/dataset persistence in PostgreSQL or browser storage (Principle III, FR-037, FR-046, SC-010).
- Geometry persisted only in intrinsic canvas pixels; drop points must be converted to intrinsic coordinates (Principle IV).
- Canvas preview and server export share the measure/layout function and font bytes; preview must call `measureAndLayoutText` unchanged (Principle V).
- Layer saves must stay inside the existing single-transaction batched upsert + thumbnail path with 1500 ms debounce (Principle VI).
- Bulk export stays async/ZIP through `export_jobs`; no merged multi-page PDFs; no batch caps; no email/signatures/QR/paywalls/social login (Principles VII, VIII).
- No image URL field anywhere in the editor; image layers reference only owned uploaded storage keys for new content.
- No extra cloud services, queues, or component libraries beyond the already installed shadcn/Base UI setup.

**Scale/Scope**: Apply to all user-facing routes/components: landing, auth pages, dashboard, editor (canvas, toolbar, inspector, layers, data panel, modals), export modal, export jobs modal, global error state. Supports designs with multiple placeholder/image layers and datasets of thousands of rows in memory. Scope excludes vector shapes, smart objects, reusable cross-design image libraries, dataset persistence, and recipient contact management.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Pre-Research Gate

- **I. Self-Hosted Stack (NON-NEGOTIABLE)** — PASS. No new infrastructure or cloud services; images remain in local volume storage and metadata in existing PostgreSQL/Drizzle; Better Auth remains email-only.
- **II. Server-Side Authorization & Data Isolation (NON-NEGOTIABLE)** — PASS. New `POST /api/designs/{id}/image-assets` authenticates and calls `requireOwnedDesign(id, session.user.id)`; stored files use `assets/<userId>/<uuid>.<ext>` served only through the already ownership-checked `/api/storage/[...key]`; layer image keys continue to be checked by `assertStorageKeyOwnership` in auto-save/export. Dataset state is client-only and does not introduce server persistence.
- **III. Minimal, Purpose-Built Data Model** — PASS. Reuses `design_elements` (JSONB `styles`) and existing `image_assets`; no new tables or columns; no `recipients`/`datasets` tables; no recipient rows in `export_jobs` or anywhere else.
- **IV. Canvas-Relative Coordinate Model** — PASS. Drop locations convert viewport coordinates to intrinsic units using canvas rect + scale; all new layer geometry is stored in intrinsic px; natural image dimensions only compute initial intrinsic layer sizing.
- **V. Rendering Parity (NON-NEGOTIABLE)** — PASS. Canvas preview continues to call `measureAndLayoutText`; no duplicate measurement logic. Dataset export serializes canonical CSV that the existing server parser/validator and renderers consume. Image fit modes map to existing CSS/sharp `contain`/`cover`/`fill` behavior.
- **VI. Durable Auto-Save & Transactional Persistence** — PASS. All layer mutations (add, delete, reorder, visibility, lock, inspector edits) use the existing `commitElements` → debounce → `autoSaveDesignAction` single transaction with thumbnail refresh and optimistic-concurrency conflict handling. No per-element saves are introduced.
- **VII. Async Export Jobs & ZIP Packaging** — PASS. Bulk export continues through `POST /api/designs/{id}/exports` → `startBulkExportAction` → `export_jobs` background ZIP; single export remains the existing render endpoint. No merged bulk PDF or retention changes.
- **VIII. Scope Discipline** — PASS. No email blasting, cryptographic signatures, QR verification, social login, paywalls/`plan_tier`, artificial batch caps, vector drawing, smart objects, or reusable cross-design asset library.

**Gate result**: PASS, no violations. Complexity Tracking table remains empty.

### Post-Design Re-Check (Phase 1)

Research and design preserved every gate: the new upload contract enforces design ownership and local storage only; the data model adds no persistent entities; dataset distribution and preview are pure client-memory logic reusing the shared parser and measurement engine; export integration only serializes in-memory rows into the existing API contract. **PASS**.

## Project Structure

### Documentation (this feature)

```text
specs/002-editor-revamp/
├── plan.md                         # This file
├── spec.md                         # Feature specification (with clarifications)
├── research.md                     # Phase 0 research and decisions
├── data-model.md                   # Phase 1 entities, state, validation, transitions
├── quickstart.md                   # Phase 1 manual/automated validation guide
├── contracts/
│   ├── image-assets-api.md         # New upload endpoint contract + lifecycle
│   ├── layer-workspace-ui.md       # Toolbar, layers panel, inspector, drag/drop contract
│   └── dataset-ui-contract.md      # Per-placeholder fields, paste distribution, preview/export
├── checklists/
│   └── requirements.md             # Spec quality checklist (16/16)
└── tasks.md                        # Not created here (/speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── app/
│   ├── globals.css                         # Blue neobrutalist tokens (existing, verify complete)
│   ├── layout.tsx                          # Root body/font theme wiring
│   ├── page.tsx                            # Landing page restyle
│   ├── error.tsx                           # Global error state restyle
│   ├── (auth)/
│   │   ├── layout.tsx                      # Card/shell primitive
│   │   ├── sign-in/page.tsx                # Shared inputs/buttons/alerts
│   │   ├── sign-up/page.tsx                # Shared inputs/buttons/alerts
│   │   └── reset-password/page.tsx         # Shared inputs/buttons/alerts
│   ├── (dashboard)/
│   │   ├── layout.tsx                      # Themed header/shell
│   │   ├── dashboard/page.tsx              # Dashboard entry
│   │   └── designs/[id]/page.tsx           # Wrap editor workspace with DatasetProvider
│   └── api/
│       ├── designs/[id]/image-assets/route.ts  # NEW: design-scoped image upload
│       ├── designs/[id]/exports/route.ts       # Existing bulk export contract (unchanged)
│       ├── designs/[id]/export/route.ts        # Existing single export (unchanged)
│       └── storage/[...key]/route.ts           # Existing authenticated image serving
├── components/
│   ├── ui/                                 # shadcn base-nova primitives restyled with blue tokens
│   │   ├── button.tsx                      # Existing; align variants/focus
│   │   ├── badge.tsx, card.tsx, checkbox.tsx, dialog.tsx, dropdown-menu.tsx,
│   │   │   input.tsx, label.tsx, select.tsx, separator.tsx, tabs.tsx,
│   │   │   textarea.tsx, tooltip.tsx       # NEW via shadcn CLI / token wrappers
│   ├── auth/SignOutButton.tsx              # Use Button primitive
│   ├── dashboard/DashboardClient.tsx       # Restyle to shared primitives/states
│   ├── editor/
│   │   ├── CanvasEditor.tsx                # Orchestrator: layers state, autosave, layout shell
│   │   ├── EditorToolbar.tsx               # Title, save status, Add Layer menu, export actions
│   │   ├── AddLayerMenu.tsx                # Dropdown: Dynamic Text, Static Text, Image
│   │   ├── LayersPanel.tsx                 # Ordered layer list + select/reorder/hide/lock/delete
│   │   ├── LayerInspector.tsx              # Common + kind-specific properties
│   │   ├── LayerCanvas.tsx                 # Stage, rendering, selection, drag, drop target
│   │   ├── DatasetProvider.tsx             # Shared in-memory dataset context + placeholder order
│   │   ├── DatasetPanel.tsx                # "Data" tab: fields, attach, stepper, clear/notices
│   │   └── PlaceholderDataFields.tsx       # Reusable N textarea/notice/paste/undo component
│   └── export/
│       ├── ExportModal.tsx                 # Dialog primitive + shared fields + upload + submit
│       └── ExportStatusModal.tsx           # Dialog primitive + themed jobs UI
├── lib/
│   ├── editor/
│   │   └── layers.ts                       # Pure layer helpers: order, reorder, labels, defaults, drop geometry
│   ├── images/
│   │   └── validate.ts                     # Pure byte signature/format/size validation (route + tests)
│   ├── datasets/
│   │   ├── parser.ts                       # Expose parseTabularGrid shared by existing parseDatasetText
│   │   ├── column-codec.ts                 # Column text <-> string[] with embedded-newline quoting
│   │   ├── distribution.ts                 # Pure paste/upload column distribution + mismatch/undo snapshot
│   │   ├── dataset-state.ts                # Pure reducer/derivations: validation, preview, canonical CSV
│   │   └── validator.ts                    # Existing server validator (unchanged or minor reuse)
│   └── utils.ts                            # Existing cn helper
├── server/
│   ├── actions/
│   │   ├── auto-save.ts                    # Add unused-image cleanup inside transaction/after commit
│   │   ├── designs.ts                      # Retain/retire old upload action carefully (no UI dependency)
│   │   └── delete-design.ts                # Existing design-level asset cleanup
│   └── auth-guard.ts                       # Existing requireOwnedDesign / storage ownership helpers

tests/
├── unit/
│   ├── layer-workspace.test.ts             # NEW: ordering/reorder/labels/drop placement/image validation
│   └── dataset-distribution.test.ts        # NEW: codec, parser grid, distribution, validation, serialization
├── contract/
│   └── editor-revamp-contracts.test.ts     # NEW: upload route guards, no recipient storage, canonical CSV accepted
└── integration/
    └── editor-revamp-assets.test.ts        # NEW (where harness permits): asset ownership/cleanup
```

**Structure Decision**: Continue the existing Next.js App Router monolith layout (`src/app`, `src/components`, `src/lib`, `src/server`, `src/db`) and the existing `tests/{unit,contract,integration}` convention. Feature-specific UI stays under `src/components/editor/`; pure logic goes under `src/lib/editor/`, `src/lib/images/`, and `src/lib/datasets/` so it is testable with the current `node:test` setup.

## Implementation Approach

### Workstream A — Shared neobrutalist component system and app-wide restyle

1. **Audit and complete `src/components/ui/`**: run `npx shadcn@latest add badge card checkbox dialog dropdown-menu input label select separator tabs textarea tooltip` against the existing `components.json`; normalise generated primitives to the blue token classes (`border-2 border-border`, `rounded-base`, `shadow-shadow`, `bg-main`/`bg-secondary-background`, `text-main-foreground`, hover translate, `focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`, disabled/error styling). Add shared class fragments if needed (e.g., panel/field/alert helpers in a small `src/components/ui/` module) rather than repeating long token strings.
2. **Verify `globals.css`** exposes the blue palette, `--shadow: 4px 4px 0 0 var(--border)`, box-shadow spacing tokens, radius/weight tokens, and usable dark tokens. Ensure root layout background/foreground uses them; remove legacy neutral-only assumptions where they would look unstyled.
3. **Restyle screens/state by state**:
   - Landing (`src/app/page.tsx`): hero/feature cards/steps/CTA using Button/Badge/Card + themed certificate mock; responsive stacking.
   - Auth layout + sign-in/sign-up/reset-password: Card shell, Label/Input/Button, themed inline alerts, links.
   - Dashboard layout + DashboardClient: header, empty state, create/rename/delete controls, cards, confirmation panel, notices, all using shared primitives; keep all server actions/API calls unchanged.
   - Error page: themed alert panel + retry Button.
   - Export status dialog/modal: use Dialog primitive with themed cards/badges/progress.
   - Editor surfaces: covered by Workstream B/C/D; no legacy neutral controls remain.
4. **Accessibility check**: visible focus, aria labels/roles, `aria-live` for save/notice/error, dialog/menu focus management from Base UI; verify narrow viewport wrapping.

### Workstream B — Unified layers workspace

1. **Pure layer helpers (`src/lib/editor/layers.ts`)**:
   - `sortLayersForRender` (ascending zIndex, createdAt/id tie-break), `sortLayersForPanel` (topmost first).
   - `normalizeZIndexes` / `moveLayer(layers, id, direction)` producing contiguous zIndex values without mutating inputs.
   - `derivePlaceholderKeys(layers)` unique trimmed keys in displayed order.
   - `layerLabel(layer, index)` from kind/field/content/assetFileName.
   - `computeDropLayerGeometry({ canvasWidth, canvasHeight, scale, rect, clientX, clientY, naturalWidth, naturalHeight })` returning intrinsic initial x/y/width/height clamped inside canvas, aspect-fit within 45% of canvas.
   - `resolveImageSrc(content)` mapping storage keys to `/api/storage/<encoded>` and leaving legacy external URLs readable.
   - `createDefaultLayer(type, existingLayers, canvas)` with unique default field key (e.g. `recipient_name`, `recipient_name_2`, …) and defaults.
2. **Refactor `CanvasEditor.tsx`** into an orchestrator that owns `elements`, `selectedId`, autosave refs/state, and dataset provider integration; renders `EditorToolbar`, `LayerCanvas`, `LayersPanel`, `LayerInspector`, `DatasetPanel` (right sidebar with Inspector/Data tabs), ExportModal, ExportStatusModal.
   - Keep existing `commitElements`, save status, conflict banner, beforeunload guard, title edit, export format, and modal wiring.
   - Add delete layer constant cleanup logic in pure helper? Asset cleanup is server-side after auto-save; client only removes the element.
3. **EditorToolbar + AddLayerMenu**:
   - Single DropdownMenu with Dynamic Text / Static Text / Image. Text kinds call `addLayer(type)`; Image triggers hidden multiple file input.
   - Keep title input, intrinsic dimensions badge, save status, export format/single/bulk/jobs buttons themed via primitives.
4. **LayersPanel**: list rows with icon/badge, label, select action, eye toggle, lock toggle, up/down reorder buttons, delete. New layer selected + scrolled into view (`scrollIntoView({ block: "nearest" })`). Handle empty state.
5. **LayerInspector**: common section (x/y/width/height/rotation/opacity/visible/lock/move up/down/delete; geometry disabled when locked) and kind sections (Dynamic Text fieldKey + typography; Static Text content + typography; Image fit select + filename). Remove "Image URL" input completely. Typography controls cover existing fields without regressing rendering parity.
6. **LayerCanvas**: renders visible elements in ascending zIndex; visible selected outline; pointer drag disabled when locked; placeholder text resolves from active preview row or manual sample fallback; text layout calls `measureAndLayoutText` unchanged; image layers use `resolveImageSrc` + object-fit. Add drop-target handlers, overlay, and callbacks to upload/create image layers.
7. **Auto-save preservation**: every mutation goes through one commit function; no new save endpoints. Reorder/visibility/lock/delete persist through existing autoSave payload fields.

### Workstream C — File-based image layers and lifecycle

1. **Image validation module (`src/lib/images/validate.ts`)**: pure `validateImageUpload({ buffer, declaredMime, fileName, size, maxBytes })` returning normalized format (`png`/`jpeg`/`webp`), extension, mime, dimensions via injectable/async sharp metadata or validated buffer check pattern. Reject empty, oversize, mismatched signature/MIME, undecodable, missing dimensions with user-facing messages. Export constants/extensions for client-side pre-check.
2. **New route `src/app/api/designs/[id]/image-assets/route.ts`**:
   - `requireAuth` → `requireOwnedDesign(id, session.user.id)`.
   - Read `FormData` `file`; enforce presence/File/size/format via validation; derive filename `${crypto.randomUUID()}${ext}`; `initStorage`; write buffer under `resolveStoragePath("assets", userId, filename)` (mkdir recursive).
   - Insert `image_assets` row `{userId, fileUrl}`. If insert fails, unlink written file. Return 201 JSON `{asset:{id,fileUrl,storageUrl,width,height,mimeType,originalName,sizeBytes}}`; map validation errors to 400/413, auth/ownership to 401/404, unexpected to 500.
   - On any later failure, clean up partial file; never expose filesystem path.
   - Do not add GET/list/reuse endpoints.
3. **Client image creation pipeline** (in CanvasEditor or a `useImageLayerUpload` hook):
   - Shared handler for file chooser and dropped files: pre-check extension/MIME/size→ immediate error toast/banner; upload each file via `FormData` to the new route; on 201 compute geometry (drop point or centre) and create an `image` layer with `content: fileUrl`, `styles: {...DEFAULT_IMAGE_STYLES, objectFit:"contain", assetFileName: originalName}`, opacity 1, next top z, selected; commit. On failure show server/network error, create no layer. Limit concurrent uploads sensibly and show busy state.
   - Add hidden file input (multiple, accept image/png/jpeg/webp) triggered from AddLayerMenu and export-submit state disabled while conflict.
   - Canvas drop uses drag-depth counter, prevents default, shows overlay; validates/ignores non-images; prevents browser navigation for file drops within app. Dropped positions use `computeDropLayerGeometry` with `getBoundingClientRect` and current scale.
4. **Asset cleanup on layer deletion**:
   - Extend `autoSaveDesignAction` transaction: before replacing, capture existing image element content keys for the design. After upsert/delete, for removed keys not present in incoming elements: delete matching owned `image_assets` rows only if no other `design_elements` row across user's designs references that key (preserves any shared/legacy references), collect storage keys; after transaction commit unlink files best-effort via ownership-checked helper, log failures. Ensure no partial files on failure.
   - Keep existing `deleteDesignAction` asset cleanup; verify it still works with new assets.
   - Retire/leave unused old `uploadImageAssetAction` only if no code references it; ensure no route exposes a list/library.
5. **Legacy compatibility**: existing image layers with `http(s)` content still render read-only in preview if present, but inspector never exposes URL input and server export continues to ignore external URLs. New uploads always use owned storage keys.

### Workstream D — Per-placeholder dataset model, paste distribution, and shared state

1. **Parser refactor (`src/lib/datasets/parser.ts`)**:
   - Extract/expose `parseTabularGrid(rawText, delimiterOption)` returning normalized records (`lineNumber`, `fields`), detected delimiter, ignored empty lines, and mixed-delimiter markers; preserve all existing RFC-4180 behavior (quoted delimiters, doubled quotes, embedded newlines, blank lines).
   - Reimplement `parseDatasetText` on top of the grid parser so existing server behavior/tests remain unchanged. Export helpers used by distribution without duplicating quote logic.
2. **Column codec (`src/lib/datasets/column-codec.ts`)**:
   - `encodeColumn(values: string[]): string` — one value per line, quote with `"..."` and double internal quotes for values containing newline or quote; ignore final trailing newline when decoding.
   - `decodeColumn(text: string): { values: string[]; error?: string }` — inverse parser supporting quoted multiline cells and unclosed-quote errors; internal blank lines decode to empty-string cells.
   - Round-trip tests for commas, pipes, tabs, quotes, escaped quotes, newlines, empty cells, and trailing newline.
3. **Distribution engine (`src/lib/datasets/distribution.ts`)**:
   - Inputs: raw text, ordered field keys, target field key, delimiter option, optional hasHeaderRow override, current snapshot.
   - Delimiter auto-detect among comma/tab/pipe (none → single column); determine header mode automatically when any first-row cell normalizes to a field key unless overridden; normalized header matching (`trim`, lowercase, non-alphanumeric runs → `_`).
   - Implement rules from `contracts/dataset-ui-contract.md`: single-column replacement (header can redirect key); multi-column atomic replace-all with header match + unmatched fill in displayed order; headerless target-first then other fields in displayed order; mismatch policies (extra columns reject unchanged; fewer leave unfilled fields empty); duplicate key-matching headers reject; notices and undo snapshot; reject unreadable/empty input unchanged.
   - Never mutate inputs; deterministic pure output for tests.
4. **Dataset reducer/derivations (`src/lib/datasets/dataset-state.ts`)**:
   - `createDatasetState`, `applyDistribution`, `setFieldText`, `setRowIndex`, `undoDistribution`, `clearDataset`, `reconcileFieldKeys`, `handleUploadText` (retains raw file text for delimiter/header re-parse), `validateDatasetState`, `getActivePreviewRow`, `serializeDatasetToCsv(selectedRowIndices)`, no-placeholder fallback grid handling.
   - Validation: equal non-zero row counts, no empty/missing field columns, no unresolved `distributionError`, parse errors, selected rows > 0; warnings for empty cells/unmatched headers/sync changes.
   - Manual edit decodes only the edited column; validation/preview/export derived synchronously.
5. **Shared provider (`DatasetProvider`)**:
   - Receives `orderedFieldKeys` from CanvasEditor; holds reducer state in React memory; exposes actions/selectors via context/hook.
   - Effects reconcile field keys when layers add/remove/rename keys, set `syncWarning`, and revalidate without silent positional remapping.
   - No storage APIs/persistence. State resets naturally on unmount/reload.
6. **Dataset UI components**:
   - `PlaceholderDataFields`: maps ordered keys to labeled Textareas, intercepts `onPaste` (preventDefault, call distribution), renders field errors, distribution notices, mismatch/rejected errors, undo banner with Undo, and clear control. Handles no-placeholder callout. Works in both editor Data tab and export modal.
   - `DatasetPanel`: file attach control, shared fields, validation summary, row stepper (Previous/Next, `Row X of N`), auto-preview active only with valid rows; fallback explanation when invalid/empty; clear/remove dataset.
   - Data panel and Inspector presented as tabs or clearly separated sections in the editor sidebar using shadcn Tabs, accessible labels, and responsive layout.
7. **Preview integration**:
   - `LayerCanvas` resolves each placeholder's display text: if `validation.valid && rowCount>0 && orderedFields.length>0` use `fields[fieldKey][rowIndex]`; else manual sample data/field label.
   - Keep manual sample input controls (which now act as fallback) in Data panel so users can still preview before entering a dataset; removing/clearing dataset restores them.
   - Stepper changes only `rowIndex`; no element mutation/autosave.

### Workstream E — Export integration and app wiring

1. **ExportModal refactor**:
   - Convert modal shell to shared Dialog primitive; retain async job state/polling/progress.
   - Show `PlaceholderDataFields` (shared context) as the main dataset area; add upload CSV/TXT control with retained raw file text + delimiter and header controls that re-run distribution; add clear-dataset and validation summary; remove the old single paste textarea and manual mapping select grid.
   - Keep row subset controls and filename pattern preview derived from canonical state; row table uses placeholder key columns (or fallback grid headers for zero-placeholder designs).
   - Submit: if valid, serialize selected rows to canonical CSV (placeholder designs: header=keys, mapping key→key, delimiter comma, header row true) or raw canonical grid for zero-placeholder; POST multipart to existing `/api/designs/[id]/exports`; handle server issues as before. Disable export while invalid/no rows/submitting.
   - Opening modal does not reset shared data; clearing in modal clears editor preview too. No dataset stored in jobs/localStorage.
2. **Single export**: send active preview row values if dataset valid/active, else manual sample data. If dataset has data but invalid, disable all export actions and direct user to fix/clear (FR-036). Keep current endpoint/element override payload and renderer unchanged.
3. **Editor page wiring (`src/app/(dashboard)/designs/[id]/page.tsx`)**: wrap `CanvasEditor` (or inside CanvasEditor root) with `DatasetProvider`; existing initial elements load unchanged. Placeholder keys derive live from layers, not a one-time server list, so adding/renaming layers updates fields immediately.
4. **ExportStatusModal**: restyle with shared dialog/cards/badges/buttons; no functional changes to polling/API.

### Workstream F — Tests and verification

1. **Unit tests** (`tests/unit/`):
   - `layer-workspace.test.ts`: order sorting, reorder z normalization, labels, default unique field keys, drop geometry (scale/rect/drop point/clamp/aspect fit), image `resolveImageSrc`.
   - `image-validate.test.ts` (or within layer-workspace): PNG/JPEG/WebP magic bytes, MIME mismatch, empty/oversize/corrupt rejection.
   - `dataset-distribution.test.ts`: column codec round-trips (quotes, escaped quotes, embedded newlines, blank/trailing lines), parser grid compatibility, all distribution rules (single-col target/header redirect, header exact/partial/unmatched fill, duplicate header rejection, headerless target-first order, extra columns reject unchanged, fewer columns empty validation, notices, undo), reducer manual edit, reconcile keys warning, validation row mismatch identification, canonical CSV serialization accepted by existing `parseDatasetText` + `validateDataset` + `suggestColumnMapping`, no-placeholder fallback grid.
2. **Contract tests**: verify new upload route includes authentication/ownership markers; verify schema still has no `recipients`/`datasets` tables and no recipient row writes are introduced; canonical CSV round-trips through existing export validator; dataset modules contain no fetch/localStorage persistence calls to database/browser storage (static checks where meaningful).
3. **Integration tests** (where DB/storage harness allows): image upload validation/ownership and cleanup path unit-testable pieces; existing `export-abort-cleanup`, `ownership-enforcement`, `quickstart-scenarios` remain green. `ownership-enforcement` static route scan will require the new route to call `requireOwnedDesign`/`requireAuth` (it does).
4. **Commands**: run `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`; execute `quickstart.md` manual scenarios for visual, keyboard, drag/drop, paste, preview, and export behavior. Mark any environment-blocked scenario explicitly with reason.
5. **No regressions**: existing 16 tests pass; auto-save conflict behavior, thumbnail generation, async export ZIP and retention, auth, ownership isolation unchanged.

## Dependencies and Ordering

1. Workstream A primitives first (needed by all UI).
2. Workstream B layer helpers/panel/inspector against existing data + Workstream C upload route/helpers can proceed in parallel after primitives; C's UI hooks land with B's toolbar/canvas.
3. Workstream D pure modules (parser grid, codec, distribution, reducer) can proceed in parallel with A–C; UI provider/fields depend on D modules and B's `orderedFieldKeys`.
4. Workstream E integrates D with editor preview and export modal after B/D.
5. Workstream F tests accompany each pure module and conclude with full automated/manual verification.

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Multi-line/quoted cells corrupt row alignment in per-field textareas | RFC-4180 column codec with round-trip tests; canonical arrays as source of truth; paste parsing reuses parser grid. |
| Headerless multi-column pastes misassign columns when pasted into a non-first field | Deterministic rule (target first, remaining fields in displayed order) documented in contract and covered by tests; notices explain assignment; undo available. |
| Partial header match with extra columns drops data | Reject paste when columns exceed unfilled fields, preserving existing data and naming extra columns; when fewer, leave fields empty and block export with explicit field errors. |
| Image upload succeeds but layer never saves, or layer deletion leaves orphan files | Upload validation cleanup on failure; transaction-aware orphan cleanup on auto-save; existing design-delete cleanup; tests for pure validation/cleanup logic. |
| Placeholder keys change while dataset is populated | Reconcile by key only, preserve matching values, clear removed, leave new empty, show warning, block until valid; never positional remap. |
| Next.js 16 / Base UI API differences for new shadcn primitives | Generate components via installed shadcn config/CLI rather than hand-writing against memory; consult local Next docs for route/page conventions; run typegen/tsc/build. |
| Export server validator rejects canonical CSV edge cases | Canonical CSV serialization tests round-trip through existing parser/validator; server remains authoritative. |
| UI still mixes legacy styles | Component-by-component restyle checklist; grep for remaining `neutral-` / hand-rolled buttons/inputs before completion. |

## Complexity Tracking

*No constitution violations or added architectural complexity. All work fits existing modules, tables, storage, and async export architecture.*
