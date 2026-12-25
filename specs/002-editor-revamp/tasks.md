---

description: "Task list for Editor Revamp — Neobrutalist UI, Unified Layers & Dataset Input"
---

# Tasks: Editor Revamp — Neobrutalist UI, Unified Layers & Dataset Input

**Input**: Design documents from `/specs/002-editor-revamp/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Included for the pure layer/dataset/image logic, contract guards, and privacy/ownership invariants because `plan.md` Workstream F and Constitution Principle II require automated checks for changes touching user-owned data. UI/visual scenarios are verified manually with `quickstart.md`.

**Organization**: Tasks are grouped by user story so each story can be implemented and validated independently after the shared foundation.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: `[US1]`–`[US5]` for user-story phases only
- Every task includes exact file paths; implementing tasks cite constrained fields from `data-model.md` where relevant

## Path Conventions

- Next.js monolith at repository root: `src/`, `tests/`, `specs/`
- UI: `src/app/`, `src/components/`
- Pure logic: `src/lib/`
- Server actions/routes: `src/server/`, `src/app/api/`
- Tests: `tests/unit/`, `tests/contract/`, `tests/integration/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Install the remaining shadcn/Base UI primitives and verify the blue neobrutalist token foundation.

- [x] T001 Install missing shadcn primitives into `src/components/ui/` using the existing `components.json` config: run `npx shadcn@latest add badge card checkbox dialog dropdown-menu input label select separator tabs textarea tooltip`; confirm Base UI, CVA, and `lucide-react` imports resolve and no duplicate packages are added.
- [x] T002 [P] Verify and complete the blue neobrutalist design tokens in `src/app/globals.css` and theme wiring in `src/app/layout.tsx`: `--background`, `--main`, `--secondary-background`, `--main-foreground`, `--border`, `--shadow`, `--spacing-boxShadowX/Y`, `--radius-base`, heading/body weights, focus ring, and usable dark-mode tokens, with root background/foreground consuming them.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Normalize the shared UI primitives every story uses. No user story UI should be implemented with raw/neutral controls after this phase.

**⚠️ CRITICAL**: Complete this phase before starting any user story.

- [x] T003 [P] Normalize form primitives in `src/components/ui/button.tsx`, `src/components/ui/input.tsx`, `src/components/ui/textarea.tsx`, `src/components/ui/label.tsx`, `src/components/ui/checkbox.tsx`, `src/components/ui/select.tsx`, and `src/components/ui/badge.tsx` to the neobrutalist token vocabulary (`border-2`, `border-border`, `rounded-base`, `shadow-shadow`, `bg-main`/`bg-secondary-background`, hover translate, `focus-visible:ring-2`, disabled/error states) per plan Workstream A.
- [x] T004 [P] Normalize overlay/layout primitives in `src/components/ui/dialog.tsx`, `src/components/ui/dropdown-menu.tsx`, `src/components/ui/tabs.tsx`, `src/components/ui/card.tsx`, `src/components/ui/separator.tsx`, and `src/components/ui/tooltip.tsx`: thick borders, offset shadow, opaque/readable content backgrounds, accessible focus outlines, and Base UI keyboard/focus behavior preserved.

**Checkpoint**: Shared neobrutalist primitives are ready; all story UI must compose these.

---

## Phase 3: User Story 1 — Consistent blue neobrutalist interface across the app (Priority: P1)

**Goal**: Apply the shared visual language to landing, auth, dashboard, global error, and export-jobs screens.

**Independent Test**: Visit `/`, `/sign-in`, `/sign-up`, `/reset-password`, `/dashboard`, the global error state, and Export Jobs; confirm every control, panel, alert, card, menu, and dialog uses the same theme with readable focus/hover/disabled states and no unstyled or legacy neutral controls on these screens. (Editor surfaces are themed as they are rebuilt in US2–US4; final app-wide audit is T043.)

### Implementation for User Story 1

- [x] T005 [P] [US1] Restyle the landing page in `src/app/page.tsx` with shared `Button`, `Badge`, and `Card` primitives, neobrutalist hero/feature/step sections, responsive layout, and accessible headings/links.
- [x] T006 [P] [US1] Restyle auth shell and forms in `src/app/(auth)/layout.tsx`, `src/app/(auth)/sign-in/page.tsx`, `src/app/(auth)/sign-up/page.tsx`, and `src/app/(auth)/reset-password/page.tsx` using `Card`, `Label`, `Input`, `Button`, and themed inline alerts; preserve all existing auth calls and error/resend states.
- [x] T007 [P] [US1] Restyle authenticated shell and dashboard in `src/app/(dashboard)/layout.tsx`, `src/components/dashboard/DashboardClient.tsx`, and `src/components/auth/SignOutButton.tsx` with themed header, empty state, design cards, create/rename/delete controls, confirmation panel, notices, and focus states; preserve API/action behavior.
- [x] T008 [P] [US1] Restyle the global error state in `src/app/error.tsx` with a themed alert panel and retry `Button`, readable error digest, and keyboard focus.
- [x] T009 [P] [US1] Restyle `src/components/export/ExportStatusModal.tsx` to use shared `Dialog`, `Card`, `Badge`, `Button`, and progress styling while preserving polling, job selection, expiry, failure text, and download links.
- [x] T010 [US1] Audit the restyled pages/components in `src/app/`, `src/components/dashboard/`, `src/components/auth/`, and `src/components/export/` against `specs/002-editor-revamp/quickstart.md` Scenario 1: remove leftover legacy neutral styling, fix keyboard focus/menu/dialog behavior, verify contrast and narrow-viewport wrapping, and ensure no unstyled default controls remain.

**Checkpoint**: US1 pages and dialogs pass the visual/accessibility audit on their own.

---

## Phase 4: User Story 2 — Unified layer management workspace (Priority: P1)

**Goal**: Present Dynamic Text, Static Text, and Image objects as layers in one Add Layer menu, Layers panel, canvas, and kind-aware inspector backed by the existing `design_elements` autosave.

**Independent Test**: Open a design, use Add Layer → Dynamic Text and Static Text, select layers on canvas and in the Layers panel, reorder, hide/show, lock/unlock, delete, edit kind-specific and common properties, wait for save, reload, and confirm canvas + panel + inspector state persisted. The Image menu item and pre-existing image layers are rendered/managed here; file-based image creation is verified independently in US3.

### Tests for User Story 2

- [x] T011 [P] [US2] Add unit tests in `tests/unit/layer-workspace.test.ts` for sorting, contiguous z-index normalization/reordering, layer labels, unique default field keys, `resolveImageSrc`, and default text/image layer factories; tests should fail before T012/T013.

### Implementation for User Story 2

- [x] T012 [P] [US2] Implement pure layer helpers in `src/lib/editor/layers.ts`: render/panel sorting, reorder/z-index normalization, label derivation, placeholder-key ordering, default layer factories (text + uploaded image), drop geometry helper, and image source resolver. Follow `data-model.md`: `Layer.id`, `Layer.type`, `Layer.field_key`, `Layer.content`, `Layer.pos_x`, `Layer.pos_y`, `Layer.width`, `Layer.height`, `Layer.rotation`, `Layer.z_index`, `Layer.is_locked`, `Layer.is_visible`, `Layer.styles`, `Layer.created_at`; `DesignElementStyles.assetFileName`, `DesignElementStyles.objectFit`; `Placeholder Field.ordering`, `Placeholder Field.uniqueness`; and the derived layer identifier rules.
- [x] T013 [P] [US2] Implement `src/components/editor/AddLayerMenu.tsx` using `DropdownMenu` with exactly Dynamic Text, Static Text, and Image items; keyboard operable, disabled during save conflict, with `onAddText(type)` and `onAddImage()` callbacks. Restricted values follow `data-model.md` `Layer.type`.
- [x] T014 [P] [US2] Implement `src/components/editor/LayersPanel.tsx`: render all layers top-first with kind icon/badge, readable identifier, select action, visibility toggle, lock toggle, up/down reorder buttons, delete action, empty state, and `aria-live` announcements. Rules follow `data-model.md` `Layer.z_index`, `Layer.is_visible`, `Layer.is_locked`, derived layer identifiers, and layer lifecycle transitions.
- [x] T015 [P] [US2] Implement `src/components/editor/LayerInspector.tsx` with common properties and kind-specific sections: Dynamic Text field key + typography, Static Text content + typography, Image fit mode + read-only filename; no image URL input anywhere. Follow `data-model.md` `Layer.field_key`, `Layer.content`, `Layer.pos_x`, `Layer.pos_y`, `Layer.width`, `Layer.height`, `Layer.rotation`, `Layer.is_locked`, `Layer.styles`; `DesignElementStyles.assetFileName`, `DesignElementStyles.objectFit`; lock disables geometry inputs; existing overflow/alignment/opacity controls map to existing `DesignElementStyles`.
- [x] T016 [US2] Implement `src/components/editor/LayerCanvas.tsx` (with `measureAndLayoutText` unchanged): render visible layers sorted by z-index, visible selection outline, pointer-drag unlocked layers using scaled intrinsic coordinates, block drag on locked layers, click-empty deselect, and image rendering through `resolveImageSrc` with CSS object-fit. Follow `data-model.md` `Layer.pos_x`, `Layer.pos_y`, `Layer.width`, `Layer.height`, `Layer.rotation`, `Layer.z_index`, `Layer.is_locked`, `Layer.is_visible`, `Layer.content`; `DesignElementStyles.opacity`, `DesignElementStyles.objectFit`.
- [x] T017 [US2] Implement `src/components/editor/EditorToolbar.tsx`: design title input, intrinsic size badge, save status/conflict/error indicators, a single `AddLayerMenu`, export format select, and Export Single / Bulk Export (ZIP) / Export Jobs buttons; remove the old separate Placeholder, Static Text, and Image Overlay add buttons.
- [x] T018 [US2] Refactor `src/components/editor/CanvasEditor.tsx` into the layer-workspace orchestrator: own layers/selection/save state and existing `commitElements` → debounce → `autoSaveDesignAction` flow; integrate `EditorToolbar`, `LayerCanvas`, `LayersPanel`, and `LayerInspector`; handle add/delete/reorder/visibility/lock/geometry/style updates through one commit path; preserve manual sample preview fallback and existing ExportModal wiring until US3/US4; cite `data-model.md` `Layer.id`, `Layer.z_index`, `Layer.is_locked`, `Layer.is_visible`, `Layer.field_key`, `Layer.styles`, `Layer.content` and layer lifecycle transitions.

**Checkpoint**: US2 layer workspace works end-to-end for text and pre-existing image layers with autosave persistence.

---

## Phase 5: User Story 3 — Add image layers without URLs (Priority: P1)

**Goal**: Create image layers through the Add Layer image file chooser or dragging image files onto the canvas, using design-scoped private uploads with lifecycle cleanup and no URL field.

**Independent Test**: Use Add Layer → Image and drop PNG/JPEG/WebP files onto the canvas; confirm layers appear at centre/drop point with preserved aspect ratio, no URL input exists, invalid/corrupt/unsupported files show errors and create no layer, saved reload/export renders the same images, and deleting the layer/design removes unused files.

### Tests for User Story 3

- [x] T019 [P] [US3] Add unit tests in `tests/unit/image-validation.test.ts` for PNG/JPEG/WebP signature acceptance, MIME/extension mismatch, empty/oversize/corrupt/unreadable rejection, and drop-geometry placement/aspect fit/clamping; tests should fail before T021/T022.
- [x] T020 [P] [US3] Add contract/static tests in `tests/contract/image-assets-contract.test.ts` verifying `src/app/api/designs/[id]/image-assets/route.ts` enforces authentication + `requireOwnedDesign`, validates via bytes/`sharp`, writes only under `assets/<userId>/...`, cleans partial files on failure, exposes no list/library route, and that the schema contains no recipient/dataset tables.

### Implementation for User Story 3

- [x] T021 [P] [US3] Implement `src/lib/images/validate.ts` with `validateImageUpload`/client pre-check helpers enforcing the `data-model.md` `Image Asset` file constraints: PNG/JPEG/WebP only, declared MIME + extension + byte signature agreement, non-empty, decodable by `sharp` with positive width/height, and `MAX_IMAGE_LAYER_BYTES` default 15 MiB; return user-facing error messages and normalized format/extension/mime/dimensions.
- [x] T022 [US3] Implement `src/app/api/designs/[id]/image-assets/route.ts` per `contracts/image-assets-api.md`: `requireAuth` → `requireOwnedDesign(id, session.user.id)`, multipart `file`, validate, write `assets/<userId>/<uuid>.<ext>` via storage helpers, insert `image_assets`, return `{ asset: { id, fileUrl, storageUrl, width, height, mimeType, originalName, sizeBytes } }`, map errors 400/401/404/413/500, and unlink partial files on any failure. Persist `data-model.md` `Image Asset.id`, `Image Asset.user_id`, `Image Asset.file_url`, `Image Asset.created_at`; returned `fileUrl` is the value stored in `Layer.content`.
- [x] T023 [P] [US3] Extend `src/server/actions/auto-save.ts` so removing image layers cleans up assets: compare previous vs incoming image-layer `content` keys inside the design transaction, delete matching owned `image_assets` rows only when no design of the same user still references the key, collect removed files, and unlink after commit with ownership checks. Follow `data-model.md` `Layer.content`, `Layer.type`, `Image Asset.user_id`, `Image Asset.file_url`, and the image-layer creation/lifecycle transitions.
- [x] T024 [P] [US3] Implement `src/components/editor/useImageLayerUpload.ts` client hook: pre-check files, POST multipart `file` to `/api/designs/{id}/image-assets`, track busy/error state, return typed asset metadata from `contracts/image-assets-api.md`, and ensure failures surface readable errors without creating layers; cite `data-model.md` `Image Asset.file_url` and the image-layer creation transition.
- [x] T025 [US3] Wire the hidden multiple image file input into `src/components/editor/EditorToolbar.tsx` and upload/create handling into `src/components/editor/CanvasEditor.tsx`: Add Layer → Image opens chooser, reset input after handling, upload each file, create one `image` layer per success at canvas centre with aspect-fit initial size, `content: asset.fileUrl`, `styles.assetFileName`, `objectFit: "contain"`, `zIndex` on top, selected; show upload busy/error state and create no layer on failure. Follow `data-model.md` `Layer.type`, `Layer.content`, `Layer.pos_x`, `Layer.pos_y`, `Layer.width`, `Layer.height`, `Layer.rotation`, `Layer.z_index`, `Layer.is_locked`, `Layer.is_visible`, `Layer.styles`, `DesignElementStyles.assetFileName`, `DesignElementStyles.objectFit`.
- [x] T026 [US3] Add canvas drag-and-drop in `src/components/editor/LayerCanvas.tsx` and pass callbacks from `src/components/editor/CanvasEditor.tsx`: drag-depth overlay, file-drop handling with navigation prevention, ignore non-image files with readable error, ignore drops during conflict/full-canvas modal, convert drop point using canvas rect + scale + `computeDropLayerGeometry`, upload via T024, and create one image layer per successful file. Follow `data-model.md` `Layer.pos_x`, `Layer.pos_y`, `Layer.width`, `Layer.height`, `Layer.rotation`, `Layer.type`, `Layer.content`, `Layer.styles` and the image-layer creation transition.

**Checkpoint**: US3 image creation via chooser and drag-and-drop works with persistence, ownership, invalid-file handling, and cleanup.

---

## Phase 6: User Story 4 — Per-placeholder dataset entry with automatic CSV distribution (Priority: P1)

**Goal**: Replace the single export paste box/mapping table with one entry area per unique placeholder field, a shared in-memory dataset, paste/file auto-distribution with validation/undo, and canonical export submission.

**Independent Test**: With placeholder fields `recipient_name`, `program`, `date`, open Bulk Export and confirm exactly three labeled textareas; paste header CSV, headerless CSV into a middle field, quoted/embedded-newline values, fewer/more-column inputs, partial headers, single-column input, upload CSV/TXT with delimiter/header controls, undo/clear, and confirm distribution, warnings, blocking errors, aligned rows, and no persisted recipient data. Export reuse and live preview stepping are verified in US5.

### Tests for User Story 4

- [x] T027 [P] [US4] Add unit tests in `tests/unit/dataset-distribution.test.ts` for parser grid/RFC-4180 edge cases, column codec round-trips (quotes, escaped quotes, embedded newlines, blank/trailing lines), every paste/upload distribution rule (single column, header match, partial header fill, duplicate matching header rejection, headerless target-first order, extra-column rejection unchanged, fewer-column empties, notices, undo), reducer manual edits, placeholder-key reconciliation warning, validation row-mismatch field identification, no-placeholder fallback grid, and canonical CSV serialization acceptance by existing parser/validator. Tests should fail before T029–T032.
- [x] T028 [P] [US4] Add contract/static tests in `tests/contract/dataset-export-contract.test.ts` verifying canonical CSV output round-trips through `parseDatasetText` + `validateDataset` + `suggestColumnMapping`, dataset modules do not call database/localStorage/sessionStorage/IndexedDB persistence, `export_jobs`/schema remain free of recipient row fields/tables, and no-placeholder canonical grid keeps existing filename token behavior.

### Implementation for User Story 4

- [x] T029 [P] [US4] Refactor `src/lib/datasets/parser.ts` to expose a shared `parseTabularGrid` primitive returning normalized raw records, detected delimiter, ignored empty lines, and mixed-delimiter markers, then reimplement `parseDatasetText` on top of it while preserving all existing public types, error messages, and behavior (existing tests must stay green).
- [x] T030 [P] [US4] Implement `src/lib/datasets/column-codec.ts` for the `data-model.md` Dataset Column Codec: `encodeColumn(values)` (one value per line, quote cells containing newline or quote, double internal quotes) and `decodeColumn(text)` (inverse, final trailing newline ignored, internal blank lines = empty cells, unclosed quotes return error). Cite `data-model.md` `DatasetState.fields`, `DatasetState.fieldTexts`, and Dataset Column Codec rules.
- [x] T031 [US4] Implement `src/lib/datasets/distribution.ts` as a pure distribution engine using T029/T030: single-column target/header-redirect replacement, multi-column atomic replace-all, auto/override header detection, normalized header matching to `Placeholder Field.ordering`/`Placeholder Field.uniqueness`, unmatched column fill in displayed order, headerless target-first then other fields displayed order, reject extras with `DistributionResult.ok=false` and unchanged state, leave unfilled fields empty and validate, `DatasetState.notices`, one-step `DatasetState.undoSnapshot`, `DatasetState.distributionError`, and `DistributionResult` fields (`ok`, `fields`, `notices`, `error`, `replacedAllFields`, `snapshotBefore`) per `data-model.md`.
- [x] T032 [US4] Implement `src/lib/datasets/dataset-state.ts` reducer/derivations: state creation, apply distribution, manual field edit through column codec, row-index update, undo, clear, `reconcileFieldKeys` (preserve matching keys, clear removed, empty new, warning, no positional remap), upload raw-text retention/reparse, validation, preview-row selector, canonical CSV serializer, and zero-placeholder fallback grid handling. Follow `data-model.md` `DatasetState.orderedFieldKeys`, `.fields`, `.fieldTexts`, `.rowIndex`, `.notices`, `.undoSnapshot`, `.distributionError`, `.syncWarning`, `.manualSampleData`, `.fallbackGrid`; `DatasetValidation.valid`, `.rowCount`, `.errors`, `.warnings`; Preview State; and canonical export serialization.
- [x] T033 [US4] Implement `src/components/editor/DatasetProvider.tsx`: React context/hook holding the reducer state in memory for the open design, receiving `orderedFieldKeys` from layers, reconciling on key changes with `syncWarning`, exposing field/paste/upload/edit/clear/undo/validation selectors, and containing zero persistence calls. Cite `data-model.md` `DatasetState.orderedFieldKeys`, `DatasetState.syncWarning`, `Placeholder Field.lifecycle`, shared-state rule, and persistence/privacy guarantees.
- [x] T034 [P] [US4] Implement `src/components/editor/PlaceholderDataFields.tsx`: exactly N labeled textareas in displayed order, helper text, per-field labels/errors, `onPaste` interception calling distribution (preventDefault), notices naming unmatched headers/fields, rejected-paste error display, undo banner/action, clear action, validation summary, and explicit "No dynamic fields" callout when N = 0. Follow `data-model.md` `DatasetState.fieldTexts`, `.notices`, `.undoSnapshot`, `.distributionError`; `Placeholder Field.uniqueness`; Dataset Column Codec; no-field rule.
- [x] T035 [P] [US4] Implement `src/components/editor/DatasetPanel.tsx` data/upload section: shared `PlaceholderDataFields`, CSV/TXT file picker with delimiter select and "first line is header" control, retained raw file text re-parse on option changes, validation summary, clear/remove dataset action, and zero-placeholder upload-only explanation; preview stepper is added in US5. Follow `data-model.md` `DatasetState.orderedFieldKeys`, `.fields`, `.fallbackGrid`; `DatasetValidation.valid`, `.errors`, `.warnings`; `Placeholder Field.uniqueness`; no-field rule.
- [x] T036 [US4] Refactor `src/components/export/ExportModal.tsx` dataset-input portion to a shared `Dialog` with `PlaceholderDataFields`/dataset upload controls and clear/validation display; remove the single paste textarea and manual placeholder-column-mapping grid; ensure it consumes `DatasetProvider` shared state and keeps async job polling/progress/status. Follow `data-model.md` `DatasetState.fields`, `.fieldTexts`, `.notices`, `.undoSnapshot`, `.distributionError`, `.syncWarning`, `Placeholder Field.uniqueness`, and no-field callout.
- [x] T037 [US4] Update `src/components/export/ExportModal.tsx` row-subset controls, filename-pattern sample preview, and export submission: derive rows/tokens from canonical shared state, preserve format/pattern controls, serialize selected rows to canonical CSV (or fallback grid for zero placeholders), and submit multipart to existing `POST /api/designs/[id]/exports` with `pasted_text`, `delimiter=comma`, `has_header_row=true`, `column_mapping`, optional `row_indices`, `format`, and `filename_pattern`; disable submit on invalid state. Follow `data-model.md` canonical export serialization, `DatasetState.fallbackGrid`, `DatasetValidation.valid`, and `Export Job` unchanged/no-recipient-field rules.
- [x] T038 [US4] Integrate `DatasetProvider` and the Data panel into `src/components/editor/CanvasEditor.tsx`: wrap editor content with the provider fed by live `orderedFieldKeys` derived from placeholder layers, render `DatasetPanel` alongside `LayerInspector` using accessible `Tabs`, preserve manual sample values as fallback preview, show sync warning when placeholder keys change, and keep export modal using the same provider. Follow `data-model.md` `Placeholder Field.ordering`, `Placeholder Field.lifecycle`, `DatasetState.orderedFieldKeys`, `.manualSampleData`, `.syncWarning`.
- [x] T039 [US4] Gate export actions in `src/components/editor/CanvasEditor.tsx` on shared dataset validation: when any dataset data exists and `DatasetValidation.valid` is false (empty/missing field column, unequal row counts, unresolved `distributionError`, parse/upload failure), disable Export Single and Bulk Export and show a readable prompt to fix or clear data; when no dataset data exists, keep manual sample single export available. Follow `data-model.md` `DatasetValidation.valid`, `.errors`, blocking-error rules, `DatasetState.fields`, `.distributionError`.

**Checkpoint**: US4 per-placeholder entry, paste/file distribution, validation, undo, shared provider, and canonical export submission work without persisting rows.

---

## Phase 7: User Story 5 — Live dataset preview on the canvas (Priority: P2)

**Goal**: Step through a valid dataset row-by-row in the editor while all placeholder layers update together, reuse the shared dataset for single export, and restore manual sample preview on clear.

**Independent Test**: With a valid multi-row dataset, use the editor Data panel stepper (Previous/Next) and confirm the row indicator updates and every visible placeholder layer (including layers sharing a field key) renders the active row within 1 second using the existing layout; start single export and verify the active row is used; clear the dataset and confirm manual sample values return while saved layer definitions are unchanged.

### Implementation for User Story 5

- [ ] T040 [P] [US5] Add the preview stepper to `src/components/editor/DatasetPanel.tsx`: when validation is valid and `rowCount > 0`, show `Row X of N` with Previous/Next buttons (Previous disabled at first row, Next at last), auto-preview from first row on valid data, and clear/remove dataset restoring fallback; when invalid/empty, disable stepper and show fallback/explanation. Follow `data-model.md` `DatasetState.rowIndex`, `DatasetValidation.valid`, `.rowCount`, and Preview State active/stepper/clear rules.
- [ ] T041 [P] [US5] Update `src/components/editor/LayerCanvas.tsx` placeholder resolution: for visible placeholder layers, when preview is active use `fields[fieldKey][rowIndex]` for every layer sharing the key; when inactive/invalid/empty fall back to `manualSampleData[fieldKey] ?? "{fieldKey}"`; keep using `measureAndLayoutText` unchanged. Follow `data-model.md` Preview State row resolution/inactive fallback, `DatasetState.rowIndex`, `.fields`, `.manualSampleData`, `Placeholder Field.uniqueness`, `Layer.type`, `Layer.field_key`, `Layer.is_visible`.
- [ ] T042 [US5] Update single export in `src/components/editor/CanvasEditor.tsx` to send the active shared preview row as `sampleData` when preview is active, otherwise manual sample values; ensure changing `rowIndex` never mutates elements/triggers autosave, and clearing/removing the dataset restores fallback preview without changing saved layer definitions/content. Follow `data-model.md` Preview State row resolution/clear, `DatasetState.rowIndex`, `.manualSampleData`, `DatasetValidation.valid`.

**Checkpoint**: US5 live preview, row stepping, single-export reuse, and clear/fallback behavior work end-to-end.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Final app-wide visual/accessibility audit, privacy/ownership audit, and full automated/manual validation.

- [ ] T043 [P] Perform app-wide visual and accessibility cleanup across `src/app/`, `src/components/`: replace any remaining legacy `neutral-*` styling or hand-rolled controls with shared primitives, verify all dialogs/menus/selects/inputs/buttons use blue neobrutalist tokens and visible focus, confirm readable contrast and no clipping/overlap at narrow viewports, and complete `quickstart.md` Scenario 1.
- [ ] T044 [P] Perform security/privacy audit on changed code in `src/app/api/designs/[id]/image-assets/route.ts`, `src/server/actions/auto-save.ts`, `src/components/editor/`, and `src/lib/datasets/`; verify server-side ownership/storage-key checks, image cleanup on failure/layer delete/design delete, zero dataset writes to database/browser storage, and add any missing assertions to `tests/contract/` or `tests/unit/`.
- [ ] T045 Run full automated validation (`npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`) against changed `src/` and `tests/` files and fix all failures, type errors, lint issues, and Next.js 16 build/typegen problems.
- [ ] T046 Execute all manual scenarios in `specs/002-editor-revamp/quickstart.md` (visual audit, unified layers + save/reload, image chooser/drop/cleanup, dataset paste/upload/undo/validation, shared preview + export reuse, ownership/failure paths) and fix any defects found in `src/components/editor/`, `src/components/export/`, `src/app/`, `src/lib/`, or `tests/`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies; T001 first, T002 can run in parallel with T001 after reading token needs.
- **Phase 2 (Foundational)**: Depends on Phase 1; T003 and T004 can run in parallel; blocks all user stories.
- **Phase 3 (US1)**: Depends on Phase 2 primitives; T005–T009 parallel, T010 depends on them.
- **Phase 4 (US2)**: Depends on Phase 2; T011/T012 first (tests before implementation, can be parallel), then T013–T017 after T012/T013 as applicable, then T018 depends on T013–T017.
- **Phase 5 (US3)**: Depends on Phase 4 (canvas/toolbar/layer state) and Phase 2; T019/T020 first, then T021/T022; T023/T024 after T022 contract; T025 depends on T024/T018/C/E; T026 depends on T025/T016/T024. `useImageLayerUpload` contract also uses T012 geometry helper.
- **Phase 6 (US4)**: Depends on Phase 2 (primitives); pure modules T029–T032 depend on T027/T028 tests and each other as documented; T033–T035 need T032; T036/T037 need T033–T035; T038/T039 need T036/T037, T017/T018 (editor shell), and T033. US4 can begin after Phase 2 for pure logic, but UI integration depends on US2.
- **Phase 7 (US5)**: Depends on US4 (provider/state/panel/canvas) and US2/US3 canvas rendering; T040/T041 can run in parallel once US4 is complete; T042 depends on T039/T040/T041.
- **Phase 8 (Polish)**: Depends on all desired user stories; T043/T044 parallel, then T045, then T046.

### User Story Dependencies

- **US1 (P1)**: Only depends on Foundational primitives; editor surfaces are restyled within US2–US4, so full audit waits for Polish T043.
- **US2 (P1)**: Depends on Foundational primitives; independent for text/pre-existing image layer workspace behavior.
- **US3 (P1)**: Builds on US2 canvas/toolbar/layers plus upload API/helpers; independently testable via chooser/drop/validation/cleanup scenario.
- **US4 (P1)**: Pure logic can be built after Foundational; shared context/export/editor integration uses US2/UM3 editors. Independently testable via dataset entry/export modal behavior without preview stepping.
- **US5 (P2)**: Depends on US4 shared state and US2/US3 canvas rendering; independently testable via row stepper/preview/single export/clear fallback.

### Parallel Opportunities

- **Setup/Foundational**: T002 with T001 (different files); T003 and T004 together after setup.
- **US1**: T005, T006, T007, T008, T009 all touch distinct files and can be implemented in parallel.
- **US2**: T011 (test file) and T012 (helper) can start together; after T012, T014, T015, T016, T017 touch distinct component files and can proceed in parallel, while T013 (menu) can also run alongside them before T018 integrates everything.
- **US3**: T019 and T020 (different test files) in parallel; T023 and T024 (server action vs client hook) in parallel after T022 contract; T021 validation and T019 tests separate files.
- **US4**: T027 and T028 test files parallel; T029 parser and T030 codec parallel; T034 fields component and T035 dataset panel parallel after T032/T033 contract.
- **US5**: T040 (DatasetPanel) and T041 (LayerCanvas) target different files and can run parallel.
- **Polish**: T043 (UI audit) and T044 (security/privacy audit/tests) can run parallel after all stories.

### Parallel Example: US4

```bash
# Tests (write first, expect failures):
Task: "Add unit tests in tests/unit/dataset-distribution.test.ts"
Task: "Add contract tests in tests/contract/dataset-export-contract.test.ts"

# Independent pure modules:
Task: "Refactor parser to expose parseTabularGrid in src/lib/datasets/parser.ts"
Task: "Implement column codec in src/lib/datasets/column-codec.ts"

# Independent UI components after state/provider contract is defined:
Task: "Implement PlaceholderDataFields in src/components/editor/PlaceholderDataFields.tsx"
Task: "Implement DatasetPanel upload section in src/components/editor/DatasetPanel.tsx"
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Complete Phase 1 Setup and Phase 2 Foundational primitives.
2. Complete Phase 3 (US1) restyle landing/auth/dashboard/error/ExportStatusModal.
3. Validate US1 with the quickstart Scenario 1 subset (pages/dialogs) and automated lint/type checks.
4. Demo the cohesive blue neobrutalist UI as the first deliverable; editor theming is completed as US2–US4 rebuild those surfaces.

### Incremental Story Delivery

1. **Foundation + US1** → cohesive visual system and restyled app shell/pages.
2. **US2** → unified layer workspace with autosave persistence for text + existing images.
3. **US3** → file/drag image layers, upload API, ownership validation, lifecycle cleanup (no URL fields).
4. **US4** → per-placeholder dataset entry, shared in-memory dataset, paste/file auto-distribution, validation/undo, canonical export.
5. **US5** → live row-stepper preview on canvas, single-export reuse, clear/fallback.
6. **Polish** → app-wide visual audit, privacy/ownership audit, full tests/lint/typecheck/build, manual quickstart scenarios.

### Parallel Team Strategy

- One developer completes Setup + Foundational primitives; then:
  - Developer A: US1 page/dialog restyles.
  - Developer B: US2 layer workspace (helper + components).
  - Developer C: US4 pure parser/codec/distribution/reducer tests + modules (after foundational; UI integration after B's editor shell).
- After US2/US4 foundations, split US3 image pipeline/client integration and US4 export/provider integration, then US5 preview, with final polish shared.

---

## Notes

- `[P]` tasks touch different files and have no dependency on incomplete tasks.
- Every task includes an exact repository path or explicit glob of files in its description.
- Tests are written before their corresponding implementations and must fail before coding where applicable.
- Constrained fields cite `data-model.md` entity/field definitions; do not restate contradictory constraints.
- Preserve existing auto-save debounce/transaction/conflict behavior, rendering parity (`measureAndLayoutText` + shared fonts), export job ZIP flow, and server-side ownership checks throughout.
- Stop at each story checkpoint to validate the independent test criteria before proceeding.
