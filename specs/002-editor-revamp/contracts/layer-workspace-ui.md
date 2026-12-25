# Contract: Unified Layer Workspace UI

**Feature**: `002-editor-revamp` | **Date**: 2026-12-25

## Toolbar and Add Layer Menu

- The top editor toolbar exposes one **Add Layer** menu (`DropdownMenu`) with exactly three items:
  - **Dynamic Text** — creates a `placeholder` layer.
  - **Static Text** — creates a `static_text` layer.
  - **Image** — opens the hidden image file chooser; does not create a layer until a file is chosen and uploaded.
- Separate top-level "Placeholder", "Static Text", and "Image Overlay" add buttons are removed.
- The menu is reachable and operable by keyboard (Enter/Space opens, arrows move, Enter selects, Escape closes, focus returns to trigger).
- The Image item includes a short hint such as "PNG, JPEG, or WebP" and must be disabled while save status is `conflict`.
- Newly created Dynamic/Static layers appear at the canvas centre, receive the top z-index, are selected immediately, and scroll into view in the Layers panel.

## Layers Panel

- Lists every layer (including hidden and locked layers) in descending stacking order (topmost first).
- Each row shows:
  - Kind icon/badge and readable identifier (see data-model derived labels).
  - Visibility toggle (eye), lock toggle, and delete action with accessible names including the layer identifier; row itself is a selectable button or contains one.
- Row actions:
  - **Select**: sets active layer; inspector updates; canvas shows selection outline for visible layers.
  - **Reorder** (move up/down buttons, plus optional drag reordering): rewrites contiguous z-index values and commits through the existing auto-save path. Keyboard-accessible move up/down buttons are the required baseline; pointer drag reorder is optional enhancement.
  - **Hide/Show**: toggles `isVisible`; hidden layers disappear from canvas, thumbnails, and exports but remain in the list.
  - **Lock/Unlock**: toggles `isLocked`; locked layers cannot be dragged on the canvas and geometry inputs are disabled until unlocked. Locked layers still render/export.
  - **Delete**: removes the layer; if selected, selection moves to the nearest remaining layer or none.
- Empty state explains how to add a first layer and points to the Add Layer menu.
- An `aria-live="polite"` region announces visibility/lock/order/delete changes where practical.

## Inspector

Shows properties for the selected layer, grouped as:

1. **Common (all kinds)**: x, y, width, height, rotation, opacity, visible toggle, locked toggle, stacking order (move up/down), delete. Geometry/rotation inputs are disabled while locked.
2. **Dynamic Text only**: field key input (inline warning when empty), typography (font size, color, weight/font style, alignment, vertical alignment, overflow mode), plus existing text style controls. No static content input.
3. **Static Text only**: text content input plus the same typography controls.
4. **Image only**: fit mode select (`contain`, `cover`, `fill`; default `contain`), read-only source filename if available, and no URL input. No typography controls are shown.

Inspector edits call the same `updateElement`/`updateElementStyles` path and schedule debounced auto-save. Switching tabs/panels does not lose unsaved layer changes.

## Canvas Interaction

- Pointer drag moves unlocked layers; mouse/touch drag updates x/y in intrinsic canvas coordinates divided by the display scale.
- Locked layers ignore drag starts (no movement).
- Hidden layers are not rendered and cannot be hit on the canvas; they can still be selected from the Layers panel.
- Selecting a layer on the canvas selects the corresponding row in the Layers panel; clicking empty canvas clears selection.
- Selected visible layers show a distinct outline; hovered/selected states use the blue theme accent.
- Text rendering continues to use `measureAndLayoutText` with the existing styles; no alternate preview layout is introduced.
- Placeholder preview values come from the shared dataset preview row when valid; otherwise from manual sample values/field labels.
- Image layers load owned storage keys through `/api/storage/<encoded key>` and legacy external URLs read-only in `<img>`; CSS `object-fit` reflects `styles.objectFit`.

## Drag-and-Drop and File Chooser

- Dragging files over the canvas shows a visible drop overlay ("Drop images to add layers") using a drag-depth counter so child elements do not flicker.
- Dropping:
  - One or more PNG/JPEG/WebP files: each file is uploaded and, on success, creates one image layer at the drop location (intrinsic coordinates, centered, aspect-fit within 45% of canvas, clamped inside canvas) and is selected.
  - Non-image files: no design change; readable error message names the unsupported file.
  - Files dropped outside the canvas: ignored safely; browser navigation on file drop is prevented while within the app.
  - Drops while the save-conflict banner is active or a modal covers the canvas: ignored (no upload/layer).
- Image file chooser accepts `.png,.jpg,.jpeg,.webp` (MIME equivalents), supports selecting multiple files, resets its value after handling so the same file can be selected again, and uses the same upload pipeline. When opened from the menu, the image layer is positioned at canvas centre.
- While an upload is in progress, the canvas/menu shows a non-blocking busy indicator and disables duplicate submission for the same file; upload failure leaves all existing layers unchanged.

## Save and Conflict Behaviour

- Every layer mutation (add/delete/reorder/visibility/lock/geometry/text/style/fit) goes through the existing `commitElements` → 1500 ms debounce → `autoSaveDesignAction` path inside a single transaction with thumbnail refresh and `expectedUpdatedAt` conflict handling.
- No per-element save requests are introduced.
- On `409 Conflict`, editing actions remain disabled via the existing conflict banner until reload, consistent with the current editor.
- Hiding/locking/order/image content survive save and reload unchanged; image files render after reload from their owned storage keys.
