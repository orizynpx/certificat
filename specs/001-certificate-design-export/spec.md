# Feature Specification: CertifiCat Design & Export Platform

**Feature Branch**: `001-certificate-design-export`

**Created**: 2026-12-21

**Status**: Draft

**Input**: User description: "Build CertifiCat, a self-hosted, Canva-style web app for creating personalized certificate/image/PDF designs and exporting them individually, selectively, or in bulk (as a ZIP)."

## Clarifications

### Session 2026-12-21

- Q: Should signup require email verification and should users be able to reset their own password by email? → A: Yes to both, using transactional auth email through an abstracted mailer (SMTP in production, a local mail-catcher in development) configured via environment settings; this covers auth email only, never certificate distribution.
- Q: When a user adds a static image overlay to a design, where does that image come from? → A: The user uploads the image file per element; it is stored as a user-owned asset reusable across that user's designs. Image overlays are ordinary layers, no built-in image library.
- Q: What output size and quality should exported PNG, JPEG, and PDF files have relative to the design's intrinsic canvas dimensions? → A: PNG/JPEG at the canvas's intrinsic pixel dimensions; PDF with one page sized to the canvas converted at 96 DPI (1 CSS pixel = 0.75 pt).
- Q: How should uploaded dataset files (CSV/TXT) and their column mappings be handled so that personal recipient data is never stored in persistent database tables? → A: Parse uploaded CSV/TXT files ephemerally in-memory (or temporary execution context) during the export run and discard them immediately after the ZIP is generated, storing zero recipient rows in PostgreSQL, while associating placeholder mapping directly to design elements or via transient export payloads.
- Q: What should happen when the same design is open in two browser tabs and both try to auto-save? → A: Each save checks whether the design changed since it was loaded; if so, the save is rejected with a clear "reload to continue" message instead of overwriting. 
- Q: What should happen if a custom font fails to load, is corrupt, or lacks glyphs needed for the text? → A: Fall back to the next available font or a built-in default for that element only; preserve layout; never silently omit or drop text.
- Q: When two rows produce the same generated filename inside a bulk ZIP export, what should happen? → A: Auto-append a unique numeric suffix (-1, -2, ...) to colliding names so each row yields a distinct file in the ZIP.
- Q: What happens if a user deletes a design or dataset while a bulk export job referencing them is pending, processing, or completed? → A: Abort all linked export jobs immediately, mark them failed with a clear reason, remove generated files, and notify the user.
- Q: Should users be able to paste data text or upload CSV/TXT files for dataset rows? → A: Yes, both methods work concurrently. If the pasted text has no delimiter, it's treated as a single column mapped to one placeholder. If delimiters are present (comma, tab, pipe), lines are split accordingly and each field mapped to placeholders. The app validates that the number of data items matches the number of placeholders; if there's a mismatch the user is notified.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Email/Password Accounts with Isolated Workspaces (Priority: P1)

A person registers with an email address and password, signs in, and lands in a private
workspace. Everything they create — designs, uploaded fonts, datasets, and export jobs — is
visible only to them. They can sign out at any time, and another user signing in sees none of
the first user's content.

**Why this priority**: Every other capability depends on knowing who the user is and on
guaranteeing that one user's work is never exposed to another. Without this, no design or
export can be safely stored.

**Independent Test**: Register two accounts, create one design under each, then confirm each
account sees only its own design and that direct attempts to open the other account's design
are refused.

**Acceptance Scenarios**:

1. **Given** a visitor with no account, **When** they register with a valid email and password,
   **Then** an account is created in an unverified state and a verification email is sent.
2. **Given** an unverified account, **When** the user opens the verification link from the email,
   **Then** the account becomes usable and they can sign in to an empty workspace.
3. **Given** a registered and verified user, **When** they sign in with the correct email and
   password, **Then** they reach their own workspace with only their own resources listed.
4. **Given** a user who has forgotten their password, **When** they request a reset, **Then** they
   receive a reset link by email and can set a new password and sign in with it.
5. **Given** a signed-in user, **When** they sign out, **Then** they can no longer access any
   workspace page until they sign in again.
6. **Given** user A owns a design, **When** user B attempts to open, edit, delete, or export it,
   **Then** the request is refused and no data is revealed.

---

### User Story 2 - Create a Design and Export One Personalized Item (Priority: P1)

A user uploads a certificate background image, places dynamic text in the spots reserved for
recipient details, previews it with sample data, and exports a single finished file. This is the
core loop that makes the product useful.

**Why this priority**: This single journey delivers the product's fundamental value. Even with
nothing else, a user can produce one personalized certificate.

**Independent Test**: Upload a background, add one dynamic text element bound to a recipient
name, enter a sample value, export one PNG, and confirm the exported file shows the sample
value in the expected position and styling.

**Acceptance Scenarios**:

1. **Given** a signed-in user, **When** they upload a PNG or JPEG background, **Then** a new
   design is created at that image's intrinsic pixel dimensions and opened in the editor.
2. **Given** a design open in the editor, **When** the user adds a dynamic text element and
   binds it to a data field, **Then** the element appears on the canvas and can be repositioned,
   resized, and rotated.
3. **Given** a preview value entered for a bound field, **When** the user views the canvas,
   **Then** the preview text appears in the element's box exactly as it will be exported.
4. **Given** a design with at least one bound field, **When** the user exports a single item as
   PNG, JPEG, or PDF, **Then** they receive one downloadable file that matches the on-screen
   preview.
5. **Given** an uploaded background that is not PNG or JPEG, **When** the user attempts to
   create a design, **Then** the upload is rejected with a clear message and no design is
   created.

---

### User Story 3 - Manage and Auto-Save Designs in a Dashboard (Priority: P2)

A returning user opens their dashboard, sees thumbnail previews of their designs, and reopens
one to continue editing. Changes save automatically as they work, so they never lose layout
work, and they can permanently delete designs they no longer need.

**Why this priority**: Reuse and continuity turn a one-off export into a repeatable workflow.
It is not required for the first successful export, so it ranks below the core loop.

**Independent Test**: Create two designs, return to the dashboard, confirm both appear with
thumbnails and last-opened times, reopen one, make an edit, reload the page, and confirm the
edit persisted.

**Acceptance Scenarios**:

1. **Given** a user with saved designs, **When** they open the dashboard, **Then** each design
   is listed with a small preview image, its title, and when it was last opened.
2. **Given** a design being edited, **When** the user pauses for roughly 1.5 seconds, **Then**
   all pending element changes are saved together and the design's preview image is refreshed.
3. **Given** an editor with unsaved changes, **When** the user reloads or reopens the design,
   **Then** the most recent saved state is shown, with no partially saved elements.
4. **Given** the same design is open in two tabs, **When** the second tab tries to save after the
   first tab has saved, **Then** the second save is rejected with a reload prompt and the first
   tab's changes remain intact.
5. **Given** an existing design, **When** the user renames it, **Then** the new title is
   reflected in the dashboard.
6. **Given** an existing design, **When** the user confirms deletion, **Then** the design, its
   elements, and its associated files are permanently removed and no longer listed.

---

### User Story 4 - Upload a Dataset File or Paste Data Text and Bulk-Export a ZIP (Priority: P3)

A user supplies recipient data either by uploading an ephemeral CSV or delimited text file, or
by pasting raw text lines into a dataset text input. They map each column (or single column
from pasted text) to design placeholders, and exports the whole set as a ZIP of individually
named files, with zero recipient rows stored in the database.

**Why this priority**: Bulk personalization is the product's headline value, but it builds on
the single-item loop and dashboard, so it follows them.

**Independent Test**: Upload a CSV with three rows for an export job, map its name column to the
design's placeholder, start a bulk export, and confirm the resulting ZIP contains three correctly
named files whose contents match their respective rows, with no dataset rows persisting in the
database.

**Independent Test (Paste)**: Paste newline-separated names into the dataset text input,
confirm they appear as single-column rows, map to the placeholder, export as ZIP, and confirm
each file matches its row.

**Acceptance Scenarios**:

1. **Given** a user with a design, **When** they upload an ephemeral CSV or delimited TXT file
   for an export run, **Then** the file is parsed in-memory for the duration of the export job
   without storing recipient rows in database tables.
2. **Given** a delimited TXT file, **When** the user chooses a delimiter among comma, tab, and
   pipe, **Then** the rows are parsed according to that delimiter ephemerally.
3. **Given** a user pastes text lines into the dataset text input, **When** the text has no
   delimiter, **Then** the app treats the input as a single-column dataset ready to map to one
   placeholder field.
4. **Given** a user pastes text lines with commas/tabs/pipes as delimiters, **When** they choose
   the matching delimiter, **Then** the app splits lines into multiple columns ready to map to
   multiple placeholder fields.
5. **Given** an ephemeral dataset and a design, **When** the user maps dataset headers to the
   design's placeholders during export setup, **Then** the mapping is used for the render run.
6. **Given** a mapped ephemeral dataset, **When** the user exports all rows, **Then** they
   receive a single ZIP archive containing one file per row, after which all dataset rows and file
   contents are discarded from server memory.
7. **Given** a mapped dataset, **When** the user selects a subset of rows and exports, **Then**
   only those rows are produced, still delivered as an ephemeral ZIP.
8. **Given** a bulk export, **When** the user sets a filename pattern such as
   `{recipient_name}_certificate`, **Then** each produced file is named from that row's values.
9. **Given** a bulk export of many rows, **When** it completes, **Then** the user is offered a
   ZIP download rather than a single merged multi-page document.
10. **Given** pasted text rows with too few or too many fields for the mapped placeholders,
    **When** validation runs, **Then** the user is notified of the mismatch before export begins.

---

### User Story 5 - Control Typography, Fonts, and Text Overflow (Priority: P4)

A user picks fonts (built-in web fonts or fonts they upload), sets alignment and a minimum
size, and chooses how long values behave inside a fixed box so that every exported name fits
without breaking the layout.

**Why this priority**: Real recipient data varies in length. Without overflow control some
exports look broken, but the feature is a refinement of the core loop rather than a blocker.

**Independent Test**: For each overflow mode, enter deliberately long and short values and
confirm the rendered result follows that mode's rule in both preview and export.

**Acceptance Scenarios**:

1. **Given** a text element, **When** the user applies a built-in web font or an uploaded
   `.ttf`/`.woff2` font, **Then** the element renders in that font in both preview and export.
2. **Given** an unsupported font file, **When** the user uploads it, **Then** the upload is
   rejected with a clear message.
3. **Given** a text element set to shrink-to-fit, **When** a long value is entered, **Then** the
   text stays on one line, shrinking toward the configured minimum size.
4. **Given** a text element set to wrap, **When** a long value is entered, **Then** the text
   wraps up to the configured maximum number of lines at a fixed size.
5. **Given** a text element set to wrap-then-shrink, **When** the value still overflows after
   reaching the maximum line count, **Then** the text shrinks until it fits.
6. **Given** a text element set to truncate, **When** the value overflows, **Then** it is cut off
   with an ellipsis; **when** set to overflow, **Then** it is allowed to extend past the box.
7. **Given** a text element centered both horizontally and vertically, **When** it renders,
   **Then** the text is anchored from the center of its box.

---

### User Story 6 - Track Export Jobs and Rely on Automatic Cleanup (Priority: P5)

A user who started a large bulk export can watch its progress, download the archive when it is
ready, see a clear failure reason if something goes wrong, and trust that old export files do
not accumulate on the server.

**Why this priority**: Confidence and hygiene for long-running work. It improves trust but is
not needed to prove the product works.

**Independent Test**: Start a bulk export, observe its status move from waiting to in progress
to complete, download the archive, then confirm a job older than the retention window is no
longer downloadable.

**Acceptance Scenarios**:

1. **Given** a bulk export has been started, **When** the user views it, **Then** its status is
   shown as pending, processing, completed, or failed.
2. **Given** an export in progress, **When** rows are rendered, **Then** a processed count
   increases and is visible to the user.
3. **Given** an export that fails, **When** the user views it, **Then** a readable error message
   is shown and the job is not marked complete.
4. **Given** a completed export, **When** the retention window (24 to 72 hours) has passed,
   **Then** its files are removed and the download is no longer available.

---

### Edge Cases

- A user requests a password reset for an address that has no account, or reuses an already
  used reset link.
- A verification or reset link has expired.
- The configured mail service is unreachable or rejects a message at signup or reset time.
- A user registers with an address that already has an account.
- A static image overlay references an asset that was deleted, or the upload is not a supported
  image format.
- A user uploads a background with extremely large or unusually small pixel dimensions; the
  design preserves those intrinsic dimensions and the editor scales the view only.
- A user uploads an empty file, a file with no rows, or a CSV whose headers are missing or
  duplicated.
- A dataset row is missing a value for a mapped field, or a value is far longer than any
  previewed sample.
- A dataset column is mapped twice, or a placeholder field has no matching header.
- An ephemeral dataset CSV or TXT file is empty, malformed, or missing required mapped headers.
- A user tries to export with a dataset whose headers do not match the design's placeholders.
- A pasted text block contains empty lines or trailing newlines that must be ignored or flagged.
- A pasted text block has rows with mismatched field counts (some lines with too few or too many delimiters).
- A pasted text block mixes delimiters inconsistently within the same dataset.
- The same filename pattern produces identical names for two different rows.
- A user closes the editor before the auto-save delay elapses, or navigates away mid-save.
- Two browser tabs edit the same design at once: the second tab's save is rejected with a
  reload prompt and the newer saved state is preserved.
- A user deletes a design or dataset while an export referencing it is running.
- An uploaded font fails to load or does not contain glyphs for the required characters.
- A bulk export is started with a very large row count and no artificial limit.
- A user attempts to reach another user's design, dataset, font, or export by guessing an
  identifier.
- An export archive is requested after its retention window has expired.
- Rotation is applied to a text element and the text must still anchor correctly.

## Requirements *(mandatory)*

### Functional Requirements

**Accounts and access**

- **FR-001**: System MUST let visitors register using an email address and password, and MUST
  require the address to be verified through a confirmation link before the account becomes
  usable.
- **FR-002**: System MUST let registered and verified users sign in and sign out.
- **FR-003**: System MUST let users request a self-service password reset by email and set a new
  password from the delivered link.
- **FR-004**: System MUST send account-related messages — verification and password reset only —
  through a single replaceable mail-sending mechanism configured by the operator, so that a
  local development mail-catcher and a production mail relay can be swapped without code
  changes.
- **FR-005**: System MUST NOT use its mail capability to send certificates, bulk messages, or any
  distribution to recipients.
- **FR-006**: System MUST NOT offer social or third-party sign-in, paid tiers, or plan-based
  feature gating.
- **FR-007**: System MUST scope every design, image asset, custom font, dataset, and export job
  to exactly one owning user.
- **FR-008**: System MUST enforce ownership checks on every read, update, and delete, and MUST
  refuse cross-account access even when the requester knows the identifier.
- **FR-009**: System MUST reject invalid, duplicate, or malformed registration details with a
  clear message.

**Designs**

- **FR-010**: Users MUST be able to create a design by uploading a PNG or JPEG background.
- **FR-011**: System MUST record the uploaded background's intrinsic width and height as the
  design's canvas size.
- **FR-012**: System MUST reject background uploads that are not PNG or JPEG.
- **FR-013**: Users MUST be able to rename a design.
- **FR-014**: System MUST list a user's designs on a dashboard with a small preview image, the
  title, and the time the design was last opened.
- **FR-015**: Users MUST be able to reopen a saved design for editing.
- **FR-016**: Users MUST be able to permanently delete a design together with its elements, its
  datasets, its export jobs, and associated files.
- **FR-017**: System MUST refresh a design's preview image each time the design is saved.
- **FR-018**: System MUST automatically save editor changes after roughly 1.5 seconds without
  user activity.
- **FR-019**: A save MUST be rejected with a clear "reload to continue" message when the design
  has changed since the editor loaded it, rather than overwriting the newer state.

**Canvas elements**

- **FR-020**: Users MUST be able to add three kinds of elements to a design: dynamic text bound
  to a data field, fixed text, and a static image overlay.
- **FR-021**: For a static image overlay, the user MUST supply the image by uploading a file,
  which is stored as an asset owned by that user and reusable across that user's designs; no
  built-in or remote-URL image library is offered.
- **FR-022**: System MUST reject image overlay uploads in unsupported formats with a clear message.
- **FR-023**: Users MUST be able to set each element's position, width, height, and rotation.
- **FR-024**: System MUST store element geometry in the background's intrinsic pixel space so
  that the design renders at the same proportions at any display size.
- **FR-025**: Users MUST be able to control each element's stacking order, lock state, and
  visibility.
- **FR-026**: System MUST preserve an element's typography and overflow settings as part of the
  design.
- **FR-027**: System MUST save all changed elements of a design together, so that a design is
  never left partially updated.

**Preview**

- **FR-028**: Users MUST be able to enter sample preview values for bound fields directly on the
  canvas.
- **FR-029**: Users with a dataset attached MUST be able to step through its rows to preview
  real values.
- **FR-030**: System MUST render preview text using the same measurement rules and the same
  font files as the final export, so preview and export cannot disagree.

**Datasets**

- **FR-031**: Users MUST be able to supply recipient data for an export job either by uploading a CSV or delimited TXT file, or by pasting raw text lines into a dataset text input.
- **FR-032**: Users MUST be able to supply recipient data ephemerally by uploading a CSV file for an export job, or by uploading a delimited TXT file and choosing the delimiter among comma, tab, and pipe.
- **FR-033**: System MUST parse dataset input (uploaded files or pasted text) entirely in-memory for the duration of the active export run, storing zero recipient rows or personal data in persistent database tables.
- **FR-034**: System MUST discard all dataset rows and input file contents from server memory immediately upon completion or failure of the export job.
- **FR-035**: Users MUST be able to map dataset column headers (from either CSV/TXT uploads or pasted text with delimiters) to a design's dynamic placeholder fields during export configuration.
- **FR-036**: System MUST report unreadable or structurally invalid dataset inputs with a clear message.
- **FR-037**: System MUST NOT maintain a standalone recipient contact list as a separate managed entity.
- **FR-038**: System MUST accept dataset input in two forms: a pasted text block (newline-separated rows) and a CSV/TXT file upload. If the pasted text contains no delimiter (comma, tab, or pipe), it is treated as a single-column dataset; if delimiters are present, the text is split into multiple columns.
- **FR-039**: System MUST validate that the number of data items (rows) matches the number of expected input columns (placeholders mapped), and MUST notify the user of any mismatch rather than silently truncating or adding rows.
- **FR-040**: System MUST validate each row's number of fields against the expected column count, and MUST notify the user of any mismatch (too few or too many delimiters/fields) rather than silently misaligning values.

**Fonts and text layout**

- **FR-041**: Users MUST be able to choose from built-in web fonts and from fonts they upload as
  `.ttf` or `.woff2`.
- **FR-042**: System MUST reject font files in unsupported formats.
- **FR-043**: Users MUST be able to set text alignment, including horizontal center with
  vertical middle, in which case text MUST be anchored from the box center.
- **FR-044**: System MUST support exactly these overflow behaviors: shrink to fit on one line
  toward a minimum size; wrap at a fixed size up to a maximum line count; wrap first and then
  shrink; truncate with an ellipsis; and allow overflow past the box.
- **FR-045**: System MUST apply each element's overflow behavior identically in preview and in
  export.

**Export**

- **FR-046**: Users MUST be able to export output as PNG, JPEG, or PDF.
- **FR-047**: System MUST export PNG and JPEG at the design's intrinsic canvas pixel dimensions,
  and MUST export PDF as a single page sized to the canvas converted at 96 DPI (1 CSS pixel =
  0.75 pt).
- **FR-048**: Users MUST be able to export one item, a selected subset of rows, or an entire
  dataset.
- **FR-049**: System MUST package any multi-row export as a single ZIP archive and MUST NOT
  produce a merged multi-page PDF for multi-row exports.
- **FR-050**: Users MUST be able to define a filename pattern using row values, and System MUST
  apply it to each produced file.
- **FR-051**: System MUST create every multi-row export as a tracked job with statuses of
  pending, processing, completed, and failed.
- **FR-052**: System MUST report a processed row count for running jobs and a readable error
  message for failed jobs.
- **FR-053**: System MUST make completed export files available for download until their expiry.
- **FR-054**: System MUST delete export files automatically once their retention window of 24 to
  72 hours has passed.
- **FR-055**: System MUST NOT send bulk email or otherwise distribute exports on the user's
  behalf.
- **FR-056**: System MUST NOT apply any artificial limit to batch size.
- **FR-057**: System MUST fall back to the next available font or a built-in default for an element whose custom font is unavailable or lacks glyphs required for its text, preserving layout and never silently omitting or dropping text.
- **FR-058**: System MUST auto-append a unique numeric suffix to any generated filename that would otherwise collide within a single ZIP archive.
- **FR-059**: On startup, System MUST mark export jobs that are stuck in processing after a restart as failed with a readable error message.
- **FR-060**: System MUST abort all export jobs whose design or dataset has been deleted, mark them failed with a clear reason, and remove their generated files.

### Key Entities *(include if data involved)*

- **User**: A person with an email address, credentials, and a private workspace, whose address
  must be verified before use. Holds no subscription level and no social-login identity.
- **Design**: A saved document owned by one user, with a title, a background template image,
  intrinsic canvas width and height, a preview image, and a last-opened time.
- **Design Element**: One layer inside a design, of type dynamic text, fixed text, or image.
  Carries a position, size, rotation, stacking order, lock and visibility flags, a data-field
  binding for dynamic text, and a set of styling and overflow settings.
- **Custom Font**: A font file uploaded by a user, in `.ttf` or `.woff2` form, usable across that
  user's designs.
- **Image Asset**: An image file uploaded by a user for a static image overlay, owned by that
  user and reusable across that user's designs.
- **Dataset**: An ephemeral collection of rows from a CSV, delimited text file, or pasted text block provided directly for an active export job, parsed in-memory, mapped transiently to placeholders, and discarded immediately after export completion with zero database persistence of rows.
- **Column Mapping**: The temporary association between an ephemeral dataset's column headers (or parsed pasted columns) and its design's dynamic placeholders during an export run.
- **Export Job**: A tracked multi-row render, owned by a user, with an output format, an
  optional row subset, a filename pattern, a status, a processed count, an error message, and an
  expiry time.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new user can register, create a design from an uploaded background, and export
  one personalized file in under 10 minutes on their first attempt.
- **SC-002**: 95% of users who open the editor and add an element complete a successful
  single-item export in that same session.
- **SC-003**: After a user stops editing, their changes are durably saved within 3 seconds, and
  a reload immediately afterwards shows no lost or partially applied edits in 100% of attempts.
- **SC-004**: For a sample of 100 dataset rows across all five overflow behaviors, 100% of
  exported items match the on-screen preview in text size, line breaks, and position.
- **SC-005**: 0 cases of one account reading, changing, or deleting another account's designs,
  fonts, datasets, or export jobs are observed in cross-account testing.
- **SC-006**: A bulk export of 1,000 rows completes and is downloadable within 15 minutes, with
  no imposed batch-size cap.
- **SC-007**: 100% of export files become unavailable at the end of their retention window, and
  no expired export file remains downloadable.
- **SC-008**: At least 90% of users who upload an ephemeral dataset or paste dataset text and map its headers successfully
  complete a bulk ZIP export on their first attempt with zero recipient rows stored in database
  tables.
- **SC-009**: Users can identify the status of a running bulk export without contacting support,
  and 100% of failed exports display a readable reason.
- **SC-010**: 95% of users who request a password reset receive the message and complete the
  reset within 10 minutes.
- **SC-011**: In 100% of concurrent-edit trials, the stale tab is shown a reload prompt and no
  saved changes are silently overwritten.

## Assumptions

- Users have modern browsers with JavaScript enabled and a stable internet connection.
- Accounts are personal; no shared or team workspaces are supported in v1.
- The application sends only transactional authentication messages (verification and password
  reset). A mail relay is configured by the operator for production, and a local mail-catcher
  stands in for development; both are selected through environment settings rather than code
  changes.
- Users have access to the inbox of the address they register with; accounts cannot be activated
  or recovered without it.
- Built-in web fonts are made available from the application's own storage rather than fetched
  from third-party services at runtime, consistent with self-hosting.
- Preview images for the dashboard are small, low-resolution JPEGs; full-fidelity rendering is
  reserved for export.
- Export retention defaults to the middle of the permitted 24-to-72-hour range and is
  configurable by the operator.
- A design's background is a single static image; multi-page designs and layered background
  pages are out of scope for v1.
- Dataset input (uploaded files or pasted text) is parsed ephemerally per export job, in-memory, and immediately discarded from server memory upon completion or failure; zero recipient rows or contact lists are ever stored in PostgreSQL.
- Certified or cryptographic signatures, QR-code verification, social sign-in, paid tiers, and
  merged multi-page PDF bulk output are explicitly out of scope for v1.
- Where the product uses stored dynamic field bindings, they are resolved per row at export
  time rather than persisted per recipient.
