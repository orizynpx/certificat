# Quickstart Validation Guide: Editor Revamp

**Feature**: `002-editor-revamp` | **Date**: 2026-12-25

Prerequisites: the repository dependencies (`npm install`), a running PostgreSQL instance configured for the app, and a browser with access to the local dev server. No dataset database tables or migrations are added by this feature.

## Commands

```bash
# Automated checks (run from repository root)
npm test
npm run lint
npx tsc --noEmit
npm run build

# Local manual verification
npm run dev
# open http://localhost:3000
```

All four automated commands must exit successfully. Existing tests (16) plus the new unit/contract/integration tests for this feature must pass.

## Scenario 1 — Blue neobrutalist UI across the app

1. Visit `/`, `/sign-in`, `/sign-up`, `/reset-password`, `/dashboard`, a design editor, the Bulk Export modal, and the Export Jobs modal.
2. **Expected**: every screen and state uses the shared blue neobrutalist palette, thick dark borders, offset shadows, rounded base corners, and consistent button/input/dialog/menu styling. No unstyled browser-default controls or legacy neutral styling remain.
3. Tab through forms/buttons and open menus/dialogs with keyboard only.
4. **Expected**: visible focus ring on every control, Enter/Space activate controls, arrow keys move through menu/select options, Escape closes dialogs/menus, and dialogs retain focus. Text remains readable and no controls clip/overlap at a narrow (~375px) viewport.

## Scenario 2 — Unified layers, reordering, visibility, lock, delete, and persistence

1. Sign in, open or create a design, and confirm there is one **Add Layer** dropdown with Dynamic Text, Static Text, and Image; confirm the old separate add buttons and every image URL field are gone.
2. Add one of each layer kind. **Expected**: each appears on the canvas centred, receives the top position in the Layers panel, is selected, and the inspector shows common properties plus only that kind's properties.
3. Add a second Dynamic Text layer with the same field key. **Expected**: both layers appear separately in the panel, and only one dataset field is produced for the key.
4. Reorder layers with the panel controls; hide one layer; lock another and try dragging it on the canvas; delete a layer.
5. **Expected**: canvas stacking changes; the hidden layer disappears from canvas/export/thumbnail but remains listed; the locked layer cannot be dragged or have geometry inputs edited until unlocked but still renders/exports; the deleted layer is removed.
6. Wait for "Saved" (about 1.5s after the last change), reload the page.
7. **Expected**: kind, order, visibility, lock, geometry, text/style, and image content all match the state before reload.

## Scenario 3 — Image layers without URLs

1. Choose **Add Layer → Image**, pick a PNG/JPEG/WebP file.
2. **Expected**: a visible image layer is created at the canvas centre with aspect ratio preserved, selected, listed as `Image · <filename>`, and no URL prompt appears. Fit mode in the inspector offers contain/cover/fill.
3. Drag one or more image files from the desktop onto a specific canvas location.
4. **Expected**: one image layer is created per file, centered at the drop point (clamped inside the canvas), aspect-fit within 45% of the canvas, and all are visible in the Layers panel. Drop overlay appears while dragging over the canvas.
5. Drop a `.txt`/PDF file onto the canvas and select an unsupported/corrupt/empty file via the chooser.
6. **Expected**: a readable error is shown; no layer is created and existing layers are unchanged.
7. Save, reload, preview, export single PNG, and run a bulk export.
8. **Expected**: the same image renders in all cases through `/api/storage/assets/<user>/<file>`; no external URL is needed. An unauthenticated request or a different user requesting the storage URL is rejected.
9. Delete the image layer and wait for save; confirm the file/asset is cleaned up (no remaining layer reference; storage file removed). Repeat by deleting a design with an image layer.

## Scenario 4 — Per-placeholder data entry and automatic CSV distribution

Prepare a design with placeholder fields in displayed order `recipient_name`, `program`, `date` (N = 3).

1. Open Bulk Export. **Expected**: exactly three labeled textareas appear, one per placeholder key. No single "Paste Recipient Data" box or manual column-mapping table appears. The editor Data panel shows the same three fields (plus preview stepper when valid).
2. Paste this CSV into the `recipient_name` textarea:

   ```csv
   recipient_name,program,date
   "Smith, Jane",Web Engineering,2026-12-25
   "Doe, John","Data Science",2026-12-26
   ```

   **Expected**: header names map by name; `recipient_name` shows Jane/John values (quoted commas preserved as single values), `program` and `date` receive their columns; row count is 2; notice/undo banner shows; row stepper shows Row 1 of 2 in the editor and preview renders Jane's values.
3. Paste CSV without a header into the middle field (`program`) with columns `A-1, B-1, C-1` and `A-2, B-2, C-2`.
   **Expected**: first column fills `program`, remaining columns fill other fields in displayed order (`recipient_name`, then `date`). Row order stays aligned.
4. Enter new values in one field manually. **Expected**: row count, validation, preview, and export eligibility update immediately; other fields are unchanged.
5. Paste a 2-column CSV into the 3-field design. **Expected**: blocking mismatch warning; unfilled field is identified; export is disabled until corrected/cleared.
6. Paste a 4-column CSV into the 3-field design. **Expected**: readable error naming extra column(s); existing field data remains unchanged (nothing silently dropped) and export/preview stay blocked until a correct paste/upload or Clear.
7. Paste a header row that matches only `recipient_name` plus two extra columns with distinct headers. **Expected**: matched column fills `recipient_name`, unmatched columns fill the remaining fields in order, and a notice names the unmatched headers.
8. Paste values containing escaped quotes and an embedded newline in a quoted field. **Expected**: each stays one cell/row, round-trips through the field textarea, and export does not split it into extra rows/columns.
9. Paste a single-column list (`Alice`, `Ben`) into `program`. **Expected**: only `program` is replaced; other fields remain; row-count validation then flags the mismatch with the other fields.
10. Press Undo. **Expected**: the pre-paste fields/notices are restored. Press Clear. **Expected**: all fields empty in both editor and modal; preview falls back to manual sample values; saved placeholder layers are unchanged.
11. Upload a CSV/TXT file with delimiter/header controls, then change the delimiter/header selection. **Expected**: fields populate/re-distribute from the same file with the same notices, mismatch handling, and export gating.

## Scenario 5 — Live preview and export reuse

1. With valid 2-row dataset entered, step Next/Previous in the editor Data panel.
   **Expected**: all visible placeholder layers update together, indicator shows current row of total, and each step reflects within 1 second. Text layout matches export treatment.
2. Open Bulk Export without re-entering data. **Expected**: all fields already contain the shared values; edits in either place appear in the other.
3. Export as ZIP. **Expected**: job starts from canonical shared rows; completed ZIP contains one file per selected row with correct values and filename pattern tokens; preview/editor still shows data until cleared.
4. Clear the dataset in either location. **Expected**: both locations clear; preview reverts to manual sample values.
5. Reload the page. **Expected**: no dataset values reappear.
6. Database check: confirm no dataset/recipient table exists and no recipient values are stored by design save, preview, or export completion/failure. Only existing layer definitions, uploaded image asset references, export job metadata, and archives (until expiry) exist.

## Scenario 6 — Ownership and failure paths

1. As user A, upload an image to A's design; attempt to POST to B's design ID or fetch A's storage URL as user B.
   **Expected**: `404` for B's design, `403/404` for A's storage key; no data/file leaks.
2. Simulate offline/failed upload or startup failure in Bulk Export.
   **Expected**: upload shows a clear error and creates no layer; failed export job shows a readable failure reason in Export Jobs; no recipient rows are stored.
3. Open the same design in two tabs, edit in one to save, then edit in the other.
   **Expected**: existing 409 conflict flow shows the reload banner; editing actions remain blocked rather than overwriting.

## Expected Results Summary

- Blue theme present across all screens/states (SC-001).
- Add Layer menu and Layers panel handle all three kinds with save/reload persistence (SC-002, SC-009).
- Image layers are created only via chooser/drop, never URL, and cleanup occurs on layer/design deletion (SC-003, SC-004).
- Export shows exactly N field textareas for N unique placeholders and auto-distributes pasted CSV with header/mismatch/undo behavior (SC-005, SC-006, SC-007).
- Preview steps row-by-row within one second and shares state with export (SC-008).
- Zero recipient rows persisted anywhere (SC-010); export flow remains usable without extra instructions (SC-011).
