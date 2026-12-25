# Feature Specification: Editor Revamp — Neobrutalist UI, Unified Layers & Dataset Input

**Feature Branch**: `002-editor-revamp`

**Created**: 2026-12-25

**Status**: Draft

**Input**: User description: "Create a new feature/002-editor-revamp like how you just told me. I've installed a component library now I think npx shadcn@latest add https://neobrutalism.dev/r/styling/blue.json Also, the UX is still terrible. In the export modal, I think the copy and paste textbox should be as many as there are placeholders in the editor, but if the user pastes a CSV into a textbox, it automatically moves the other columns to the other textboxes"

## Clarifications

### Session 2026-12-25

- Q: Should this revamp add genuinely new layer types such as drawn vector shapes and reusable smart objects, or should it unify the existing dynamic text, static text, and image layers into one Photoshop-style layer workspace while keeping the model extensible for those types later? → A: Option A — unify existing Dynamic Text, Static Text, and Image layers under one Layers panel and Add Layer menu; no vector drawing or smart objects yet.
- Q: When a user adds an image layer from a file, should the uploaded image also be saved as a reusable asset in that user's personal library for future layers and designs, or only attached to that specific layer/design? → A: Option B — attach uploaded images only to the specific image layer; deleting the layer/design removes the image file when no longer used.
- Q: When a user pastes CSV or tabular text into one placeholder field while other placeholder fields already contain data, should the paste replace the affected fields, append rows to them, or ask the user to choose? → A: Option A — single-column paste replaces only the target field; multi-column paste replaces all affected placeholder fields at once with a clear notice and undo option.
- Q: Should the editor's dataset panel and the export modal share one live dataset state for the design, so data entered or adjusted in either place appears in the other until cleared, or should live preview and export each maintain separate data? → A: Option A — one shared in-memory dataset per open design for both editor preview and export; clearing removes it from both; not persisted across reloads or to the database.
- Q: When pasted tabular text has a header row where only some column names match placeholder field keys, how should the unmatched columns be assigned? → A: Option A — map matched headers by name; fill remaining unfilled placeholder fields with unmatched columns in displayed order; show a notice naming unmatched headers.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consistent blue neobrutalist interface across the app (Priority: P1)

As a CertifiCat user, I want every screen and control to share the same bold blue neobrutalist visual language so the product feels cohesive, intentional, and easy to read instead of looking like an unfinished starter app.

**Why this priority**: The current UI looks inconsistent and unpolished, which undermines trust and makes core workflows harder to discover. A shared visual system must establish the baseline for all editor improvements.

**Independent Test**: Visit the landing page, sign-in/sign-up pages, dashboard, design editor, export modal, export status dialog, and error/empty states; confirm all screens and interactive controls use the same blue neobrutalist styling, hierarchy, focus states, and readable contrast.

**Acceptance Scenarios**:

1. **Given** a visitor opens any user-facing page, **When** the page renders, **Then** headings, panels, buttons, inputs, dropdowns, dialogs, badges, and notifications follow the same blue neobrutalist theme.
2. **Given** a user tabs through interactive controls, **When** focus moves, **Then** each control has a clearly visible focus state and sufficient color contrast in default, hover, active, disabled, and error states.
3. **Given** a user opens a dialog, dropdown, or file picker trigger, **When** it appears, **Then** it matches the shared visual system and never falls back to unstyled browser-default controls.
4. **Given** a user is on a narrow viewport, **When** a page or editor panel renders, **Then** the neobrutalist styling remains usable without clipped text or overlapping controls.

---

### User Story 2 - Unified layer management workspace (Priority: P1)

As a designer, I want all editable objects on the canvas to behave as layers in one layers workspace, so I can add, select, reorder, hide, lock, and delete placeholder text, static text, and image layers consistently.

**Why this priority**: The current split between “Placeholder”, “Static Text”, and “Image Overlay” creates three disconnected workflows. A single layer model is the foundation for image drop, layer ordering, and a cleaner editor.

**Independent Test**: Open a design, use one Add Layer menu to create each layer kind, then select, reorder, hide, lock, and delete layers from the Layers panel and confirm each change is reflected on the canvas and persists after reload.

**Acceptance Scenarios**:

1. **Given** the editor toolbar, **When** the user opens the Add Layer menu, **Then** one menu offers the layer kinds: Dynamic Text (placeholder), Static Text, and Image.
2. **Given** the user chooses a layer kind from the Add Layer menu, **When** the layer is created, **Then** it appears on the canvas, is selected automatically, and appears in the Layers panel.
3. **Given** multiple layers exist, **When** the user views the Layers panel, **Then** each layer shows its kind and a readable identifier, and the list reflects the visual stacking order.
4. **Given** a layer in the Layers panel, **When** the user selects it, **Then** the inspector shows only properties relevant to that layer kind while common properties (position, size, rotation, opacity, visibility, lock, stacking order) remain available.
5. **Given** a layer in the Layers panel, **When** the user reorders it, **Then** its stacking order changes on the canvas and persists after save and reload.
6. **Given** a layer in the Layers panel, **When** the user hides it, **Then** it disappears from the canvas preview and is omitted from exports, while remaining listed in the Layers panel.
7. **Given** a layer in the Layers panel, **When** the user locks it, **Then** direct canvas manipulation of that layer is blocked while other layers remain editable.
8. **Given** a layer in the Layers panel, **When** the user deletes it, **Then** it is removed from the canvas and persists as deleted after save and reload.

---

### User Story 3 - Add image layers without URLs (Priority: P1)

As a designer, I want to add image layers by choosing an image file or dragging an image directly onto the canvas, so I never have to find and paste a hosted image URL.

**Why this priority**: The current “Image URL” field is unusable for normal users and breaks the promise of a self-contained design tool. File-based and drag-and-drop insertion are essential.

**Independent Test**: Open a design, choose Image from the Add Layer menu and pick a local image; repeat by dragging a local image file from the desktop onto the canvas; confirm each creates a visible image layer, no URL input exists, and both layers render in preview, saved reload, and export.

**Acceptance Scenarios**:

1. **Given** the Add Layer menu is open, **When** the user chooses Image, **Then** the system opens the user's file chooser for image files.
2. **Given** the file chooser is open, **When** the user selects a supported image file, **Then** an image layer is created from that file, appears on the canvas, and is selected.
3. **Given** the editor canvas is visible, **When** the user drags an image file from outside the browser and drops it onto the canvas, **Then** an image layer is created from that file and positioned at the drop location.
4. **Given** multiple image files are dropped at once, **When** they are accepted, **Then** one image layer is created per file and all are visible in the Layers panel.
5. **Given** an image layer is selected, **When** the inspector renders, **Then** it offers image-relevant controls (such as fit mode) and does not show an image URL input.
6. **Given** an unsupported, empty, or unreadable file is chosen or dropped, **When** validation runs, **Then** the system shows a clear error and does not create or leave a broken layer.
7. **Given** an image layer was created from an uploaded file, **When** the design is saved, reloaded, or exported, **Then** the same image content is rendered without requiring any external URL.
8. **Given** a user drops a non-image file or drops an item outside the canvas, **When** the action completes, **Then** the system either ignores it safely or shows a clear unsupported-file message without modifying the design.

---

### User Story 4 - Per-placeholder dataset entry with automatic CSV distribution (Priority: P1)

As a user preparing a personalized export, I want one paste area per placeholder field in the export configuration, and when I paste CSV or tabular text into any field, I want the remaining columns automatically distributed into the other placeholder fields.

**Why this priority**: The current single paste box and separate column-mapping table are confusing. Matching input areas directly to the design's placeholders makes data entry self-explanatory and reduces export setup errors.

**Independent Test**: Create a design with multiple placeholder fields, open the export configuration, paste a CSV row or multi-row CSV block into one placeholder field, and confirm the other columns populate the other placeholder fields with aligned rows and no manual mapping required.

**Acceptance Scenarios**:

1. **Given** a design has N unique placeholder fields, **When** the user opens the paste-data view in the export configuration, **Then** the view shows exactly N labeled text areas, one per placeholder field.
2. **Given** multiple placeholder layers share the same field key, **When** the paste-data view renders, **Then** that field is shown once and all layers bound to it use the same value.
3. **Given** the paste-data view is empty, **When** the user pastes a CSV block into any placeholder field, **Then** the system parses the block and automatically places the first column in the field where it was pasted and the remaining columns into the other placeholder fields in placeholder order.
4. **Given** pasted tabular text includes a header row whose names match placeholder field keys, **When** parsing succeeds, **Then** values are distributed by matching header names rather than solely by column position.
5. **Given** the user pastes multiple data rows, **When** the columns are distributed, **Then** each placeholder field receives one value per row in the same row order so values remain aligned across fields.
6. **Given** a placeholder field contains multi-line values, **When** the user edits or pastes into it, **Then** the parsed dataset, row count, and validation feedback update immediately.
7. **Given** tabular text has quoted fields, escaped quotes, or a header row, **When** it is parsed, **Then** quoted values are preserved as one value and do not split across columns.
8. **Given** pasted text has more or fewer columns than placeholder fields, **When** distribution finishes, **Then** the system shows a clear mismatch warning and never silently drops or misassigns data.
9. **Given** placeholder fields contain unequal numbers of values, **When** validation runs, **Then** the system reports the row-count mismatch, identifies the affected fields, and blocks export until corrected.
10. **Given** the user uploads a CSV or delimited TXT file, **When** parsing succeeds, **Then** the same per-placeholder fields are populated with the parsed columns and rows.
11. **Given** the user wants to start over, **When** they choose to clear the dataset, **Then** all per-placeholder values are cleared and the form returns to its empty state.
12. **Given** any dataset is pasted or uploaded, **When** the export runs or fails, **Then** recipient rows remain ephemeral in memory and zero recipient rows are stored in persistent database tables.
13. **Given** placeholder fields already contain values, **When** the user pastes a single column into one field, **Then** only that field is replaced; **When** the user pastes a multi-column table, **Then** all affected placeholder fields are replaced together after a clear notice and an undo action is available.
14. **Given** a pasted header row matches only some placeholder field keys, **When** distribution completes, **Then** matched columns map by header name, unmatched columns fill the remaining unfilled placeholder fields in displayed order, and a visible notice names the unmatched headers.

---

### User Story 5 - Live dataset preview on the canvas (Priority: P2)

As a user, I want to attach a dataset to the editor and step through its rows directly on the canvas, so I can verify layouts against real recipient data before exporting.

**Why this priority**: It closes the feedback loop between data entry and visual layout. It depends on the unified layer model and per-placeholder dataset entry, so it follows the P1 work.

**Independent Test**: With a design containing placeholders, attach or enter sample dataset rows from the editor, step forward and backward through rows, and confirm the canvas updates to the current row while saved design layer definitions remain unchanged.

**Acceptance Scenarios**:

1. **Given** a design with placeholder layers, **When** the user opens the data panel in the editor, **Then** a clearly visible action allows attaching a dataset or entering data.
2. **Given** a dataset with multiple rows is attached, **When** preview starts, **Then** the canvas renders the placeholder values from the first row and shows the current row position out of the total.
3. **Given** preview is on a row, **When** the user moves to the next or previous row, **Then** the canvas updates all placeholder values together and updates the row indicator.
4. **Given** a dataset is attached for preview, **When** the user starts an export, **Then** the already-entered data and mapping are available in the export flow without re-entering the dataset.
5. **Given** the editor and export flow are open for the same design, **When** the user edits the shared dataset in either place, **Then** the other reflects the change, and clearing/removing it clears that live dataset everywhere for the open design.
6. **Given** a dataset is attached for preview, **When** the page is reloaded or the user returns later, **Then** the dataset is not restored because it is not persisted.
5. **Given** a dataset is detached or cleared, **When** preview ends, **Then** placeholders return to manual sample values or field labels and the saved design itself is unchanged.
6. **Given** a row is previewed, **When** text is measured and laid out, **Then** it uses the same layout rules as the final export.
7. **Given** a dataset is attached in the editor, **When** it is previewed and later discarded, **Then** no recipient rows are written to persistent storage.

---

### Edge Cases

- What happens when a design has no dynamic placeholder fields and the user opens dataset input?
- What happens when placeholder fields are added, renamed, or removed while the data panel is populated?
- What happens when a user pastes a CSV whose header names only partially match placeholder keys?
- What happens when a CSV contains inconsistent row widths, blank rows, embedded newlines, or malformed quotes?
- What happens when a user pastes a single value into a field with multiple other placeholder fields?
- What happens when an image file is very large, corrupt, zero bytes, or in an unsupported format?
- What happens when an image upload fails mid-way or the network disconnects?
- What happens when a user drops files onto the canvas while a layer is locked or while an export is running?
- What happens when layers are hidden or locked and the user exports or reloads the design?
- What happens when all layers are deleted or the largest allowed set of layers is present?
- What happens when a dataset contains thousands of rows and the user steps rapidly through preview rows?
- What happens when the same placeholder field is used by multiple layers, including hidden layers?

## Requirements *(mandatory)*

### Functional Requirements

**Visual system**

- **FR-001**: System MUST apply the blue neobrutalist visual theme consistently to all user-facing screens and states: landing page, authentication pages, dashboard, editor, dialogs, dropdowns, notifications, empty states, loading states, and error states.
- **FR-002**: System MUST use shared visual primitives for common controls (buttons, inputs, text areas, selects, dialogs, menus, badges, and panels) so spacing, borders, shadows, typography, and color treatments are consistent.
- **FR-003**: All interactive controls MUST expose clear hover, active, disabled, error, and keyboard-focus states with readable color contrast.
- **FR-004**: Dialogs, dropdowns, file choosers, and confirmation prompts MUST match the shared visual theme instead of browser-default styling.
- **FR-005**: The themed layout MUST remain usable and readable on desktop and narrow viewports without overlapping or clipped controls.

**Unified layers**

- **FR-006**: System MUST treat all design objects as layers in a single unified layer model with exactly three kinds in this revamp: Dynamic Text (placeholder), Static Text, and Image. The layer model MUST remain extensible for future layer kinds without changing saved layer geometry.
- **FR-007**: Editor toolbar MUST expose one Add Layer control with a menu offering Dynamic Text, Static Text, and Image; separate top-level “Placeholder”, “Static Text”, and “Image Overlay” add buttons MUST be removed.
- **FR-008**: System MUST provide a Layers panel listing all layers in visual stacking order with a readable identifier and layer-kind indicator.
- **FR-009**: Users MUST be able to select, reorder, hide/show, lock/unlock, and delete any layer from the Layers panel.
- **FR-010**: Reordering a layer MUST change its visual stacking order on the canvas and persist after save and reload.
- **FR-011**: Hiding a layer MUST remove it from canvas preview and exports while keeping it in the Layers panel and saved design.
- **FR-012**: Locking a layer MUST prevent direct canvas movement or resizing of that layer while leaving other layers editable and preserving the locked layer in preview and exports.
- **FR-013**: Newly created layers MUST appear on the canvas, be selected, and be included in the Layers panel.
- **FR-014**: The inspector MUST show common layer properties (position, size, rotation, opacity, visibility, lock, stacking order) for every layer and only kind-specific properties for the selected layer.
- **FR-015**: System MUST allow keyboard users to reach and operate the Add Layer menu, Layers panel actions, and inspector controls.

**Image layers**

- **FR-016**: Choosing Image from the Add Layer menu MUST open the user's file chooser for image files.
- **FR-017**: Selecting a supported image file from the file chooser MUST create an image layer loaded from that uploaded file and place it on the canvas.
- **FR-018**: Dropping one or more image files from outside the browser onto the canvas MUST create one image layer per file, positioned at the drop location.
- **FR-019**: Image layers MUST NOT expose or require an image URL field anywhere in the editor.
- **FR-020**: System MUST accept image files in PNG, JPEG, and WebP formats and reject unsupported, empty, corrupt, or unreadable files with a clear message without creating a broken layer.
- **FR-021**: Image layers MUST support fit/scale behavior (at least contain and cover) and preserve aspect ratio by default while allowing position, size, rotation, and opacity edits.
- **FR-022**: Uploaded images MUST be attached only to the specific image layer and design where they were added; they MUST NOT be offered as a reusable cross-design asset library in this revamp. Uploaded image assets MUST be accessible only to the owning user, MUST render the same uploaded image in preview, saved reload, and export, and MUST be cleaned up when the layer or design is deleted and the file is no longer referenced.
- **FR-023**: If an image upload fails, System MUST not leave an orphan layer or must clearly mark the layer as failed with a retry or removal path.

**Placeholder-aligned dataset entry**

- **FR-024**: Export configuration paste-data view MUST render one labeled entry area per unique placeholder field in the design.
- **FR-025**: Multiple placeholder layers sharing the same field key MUST share one entry area and one set of values.
- **FR-026**: Each placeholder entry area MUST accept multiple values, one per row, so users can enter data for many recipients.
- **FR-027**: Pasting CSV, TSV, pipe-delimited, or comma-separated tabular text into any placeholder entry area MUST automatically parse the pasted block and distribute columns across the matching placeholder entry areas. A single-column paste MUST replace only the field it was pasted into. A multi-column paste MUST replace all placeholder fields it distributes into at once, MUST show a clear notice that existing values were replaced, and MUST offer an undo action. Paste MUST NOT silently mix old and new rows across fields.
- **FR-028**: When pasted text has a header row, System MUST map columns whose header names match placeholder field keys by name. Unmatched columns MUST fill the remaining unfilled placeholder fields in their displayed order, and the system MUST show a visible notice naming the unmatched headers. When no header matches any placeholder field, System MUST assign the first column to the field where the paste occurred and remaining columns to the other placeholder fields in their displayed order.
- **FR-029**: When multiple rows are pasted, System MUST distribute values so each row remains aligned across all placeholder fields, preserving row order.
- **FR-030**: System MUST preserve quoted values, escaped quotes, and embedded delimiters/newlines as single field values during parsing.
- **FR-031**: When pasted text has more or fewer columns than placeholder fields, System MUST show a readable mismatch warning, avoid silently dropping data, and require correction before export.
- **FR-032**: System MUST validate that all placeholder fields contain the same number of data rows and MUST NOT silently truncate, pad, or reorder mismatched data.
- **FR-033**: Uploading a CSV or delimited TXT file MUST populate the same per-placeholder entry areas as pasted data, while retaining delimiter selection and header detection.
- **FR-034**: Editing values in any placeholder entry area MUST immediately update the parsed dataset, row count, validation state, and export mapping.
- **FR-035**: Users MUST be able to clear all dataset fields, remove an attached dataset, and see validation errors that identify which fields need attention.
- **FR-036**: Export MUST remain blocked while dataset validation errors prevent a reliable row-to-placeholder mapping.
- **FR-037**: Dataset entry MUST preserve existing ephemeral-privacy behavior: pasted or uploaded recipient rows MUST be parsed only for the active preview/export and MUST NOT be stored in persistent database tables after completion, cancellation, or failure.
- **FR-038**: When a design has no placeholder fields, System MUST explain that there are no dynamic fields to populate instead of showing an unusable single data box.

**Live dataset preview**

- **FR-039**: The editor MUST provide a visible way to attach or enter dataset rows for the design and start row-by-row preview.
- **FR-040**: In preview, System MUST display the current row's values in all visible placeholder layers on the canvas and show the current row position and total row count.
- **FR-041**: Users MUST be able to move to the next and previous rows, with canvas values updating together for the active row.
- **FR-042**: The editor dataset panel and export modal MUST share one live in-memory dataset for the open design. Dataset values entered, pasted, or uploaded in either place MUST appear in the other without requiring duplicate entry. Clearing or removing the dataset MUST clear it from both places.
- **FR-043**: Removing a preview dataset MUST restore manual sample preview values or field labels without altering saved placeholder definitions or layer content.
- **FR-044**: Preview rendering MUST use the same text measurement, overflow, font, and alignment behavior as final export.
- **FR-045**: Adding, removing, or renaming placeholder fields while a dataset is attached MUST update the dataset field set and warn the user rather than silently misaligning existing values.
- **FR-046**: Live dataset preview MUST NOT persist recipient rows or contact lists in the database.

### Key Entities *(include if feature involves data)*

- **Layer**: One editable object on a design. Attributes include kind (dynamic text, static text, image), position, size, rotation, opacity, visibility, lock state, stacking order, content/value binding, and kind-specific presentation settings.
- **Placeholder Field**: A named dynamic field referenced by one or more dynamic text layers. Its unique field keys determine the number of dataset entry areas, preview bindings, and export mappings.
- **Image Asset**: An uploaded image file owned by a user and attached only to the image layer where it was added. It has no requirement for an external URL, is not offered as a reusable cross-design library in this revamp, and is cleaned up when its layer/design is deleted and no references remain.
- **Dataset Input**: An ephemeral collection of rows and columns pasted or uploaded for preview or export, with per-field values, row alignment, and validation state. It is never stored as a managed recipient list in persistent storage.
- **Dataset Preview State**: The active row position and temporary row values shown on the canvas while stepping through an attached dataset.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A visual audit of all user-facing screens finds 100% using the blue neobrutalist theme with no unstyled default controls or mixed legacy styles.
- **SC-002**: At least 90% of first-time testers can find and use the Add Layer menu to create a Dynamic Text, Static Text, or Image layer on their first attempt.
- **SC-003**: 100% of image layers can be created through the file chooser or drag-and-drop with zero prompts for an image URL.
- **SC-004**: A supported image file dropped onto the canvas appears as an image layer within 2 seconds for typical certificate-sized images, and unsupported files produce a readable message within 1 second.
- **SC-005**: For designs with N unique placeholder fields, export configuration displays exactly N corresponding data entry areas in 100% of test cases, including designs with shared placeholder keys.
- **SC-006**: At least 90% of users can paste a multi-column CSV into one placeholder field and see all placeholder fields populated correctly on their first attempt.
- **SC-007**: 100% of tested row-count and column-count mismatches produce a clear warning, block export, and never silently drop or misassign data.
- **SC-008**: Users can step through a multi-row dataset in preview and see the canvas update for each row within 1 second per step.
- **SC-009**: 100% of designs saved and reloaded preserve layer order, visibility, lock state, image-layer content, and placeholder bindings.
- **SC-010**: Automated and manual checks confirm zero recipient rows are stored in persistent database tables and no dataset survives a page reload after dataset preview, export completion, or export failure.
- **SC-011**: At least 95% of users who complete dataset entry can locate and launch a valid export without external instructions.

## Assumptions

- The project has the blue neobrutalist design system installed and available for reuse; implementation will verify its installation and complete any missing setup before restyling.
- The existing self-hosted architecture, authentication, ownership rules, auto-save behavior, rendering parity, and export/retention rules remain unchanged unless explicitly mentioned in this specification.
- Unified layers are primarily a user-facing interaction and information-architecture change over the existing layer kinds (dynamic text/placeholder, static text, image); full vector-drawing tools and general-purpose smart-object scripting are out of scope for this revamp. The layer model must remain extensible so those kinds can be added later.
- Existing placeholder layers remain backward compatible when designs are loaded; users do not need to recreate saved designs.
- Image layer assets remain private to their owning user, are attached only to the specific layer/design where they were added, and are stored in local persistent storage consistent with the existing system; no reusable cross-design image library is required in this revamp.
- The export flow continues to support CSV/TXT upload alongside pasted per-placeholder input; uploading populates the same fields so users can review and correct values before exporting.
- Pasting CSV/tabular data is expected to be the primary fast path; manual per-field entry remains available for small edits and single-recipient previews.
- Dataset rows remain ephemeral and are never converted into a persistent recipient contact list.
- Live dataset preview is initiated from the editor and shares the same entered dataset with the export flow.
- Desktop browser use is the primary target; narrow viewports must remain usable but mobile-first design is not required.
