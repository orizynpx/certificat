# Tasks: CertifiCat Design & Export Platform

**Input**: Design documents from `/specs/001-certificate-design-export/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Test tasks are included as requested for robust backend and export validation.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story, referencing `data-model.md` constraints explicitly.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3, US4, US5, US6)
- Include exact file paths in descriptions

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Project initialization, database setup, and storage directory structure per `plan.md` and `research.md`.

- [x] T001 Initialize Next.js App Router project structure with TypeScript, Tailwind, and Drizzle ORM per `plan.md`
- [x] T002 [P] Configure database connection client in `src/db/client.ts` referencing `data-model.md` and environment variables
- [x] T003 [P] Create local Docker Named Volume storage initialization utility in `src/lib/storage.ts` for template backgrounds, thumbnails, custom fonts, image assets, and export archives per `research.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T004 Setup database schema and migration scripts in `src/db/schema.ts` defining `users`, `designs`, `design_elements`, `custom_fonts`, `image_assets`, and `export_jobs` per `data-model.md`
- [x] T005 [P] Configure Better Auth server and client integration in `src/lib/auth.ts` and `src/app/api/auth/[...all]/route.ts` with email/password, email verification, and password reset via transactional mailer per `spec.md` (FR-001–FR-005)
- [x] T006 [P] Implement server-side ownership enforcement middleware / helper in `src/server/auth-guard.ts` enforcing Principle II for all resource lookups
- [x] T007 Implement shared deterministic text measurement and layout engine in `src/lib/rendering/text-measurement.ts` satisfying `(text, width, height, styles) -> { finalFontSize, lines[] }` and 5 overflow modes per Principle V
- [x] T008 Configure application routing and error handling layout in `src/app/layout.tsx` and `src/app/error.tsx`

**Checkpoint**: Foundation ready - user story implementation can now begin in parallel

---

## Phase 3: User Story 1 - Email/Password Accounts with Isolated Workspaces (Priority: P1) 🎯 MVP

**Goal**: Enable users to register with email/password, verify email, log in/out, and access a private workspace where cross-account access is strictly blocked server-side.

**Independent Test**: Register two accounts, verify emails, create a resource under each, and verify cross-account access refusal.

- [x] T009 [P] [US1] Create database migration or verify Better Auth schema tables in `src/db/schema.ts` citing `data-model.md` (`users` fields: `id`, `email`, `email_verified`, `password_hash`)
- [x] T010 [P] [US1] Implement registration, email verification, and password reset UI pages in `src/app/(auth)/sign-up/page.tsx`, `src/app/(auth)/sign-in/page.tsx`, and `src/app/(auth)/reset-password/page.tsx`
- [x] T011 [US1] Implement workspace layout and session check in `src/app/(dashboard)/layout.tsx` enforcing authenticated access per `spec.md` (FR-001–FR-008)

**Checkpoint**: User Story 1 fully functional and testable independently

---

## Phase 4: User Story 2 - Create a Design and Export One Personalized Item (Priority: P1) 🎯 MVP

**Goal**: Allow authenticated users to upload a PNG/JPEG background template, place dynamic/static text or image overlays, preview with sample data, and export a single item as PNG, JPEG, or PDF.

**Independent Test**: Upload background, add bound placeholder, enter preview value, export single PNG and verify visual match.

- [x] T012 [P] [US2] Create Drizzle models and server actions for `designs` and `image_assets` in `src/server/actions/designs.ts` citing `data-model.md` (`designs.id`, `designs.user_id`, `designs.title`, `designs.background_url`, `designs.canvas_width`, `designs.canvas_height`, `image_assets.file_url`)
- [x] T013 [P] [US2] Implement design creation and background upload route in `src/app/api/designs/route.ts` validating PNG/JPEG formats per `spec.md` (FR-010–FR-012)
- [x] T014 [US2] Build canvas editor core component and toolbars in `src/components/editor/CanvasEditor.tsx` handling intrinsic pixel coordinate scaling per Principle IV
- [x] T015 [US2] Implement single-item export rendering action and endpoint in `src/server/actions/export-single.ts` producing PNG, JPEG, and PDF at intrinsic canvas dimensions or 96 DPI per `spec.md` (FR-043–FR-044)

**Checkpoint**: User Story 2 fully functional and testable independently

---

## Phase 5: User Story 3 - Manage and Auto-Save Designs in a Dashboard (Priority: P2)

**Goal**: Provide dashboard listing of saved designs with ~400px JPEG thumbnails, debounced auto-save (~1.5s) with batched element upserts in a single transaction, optimistic concurrency check against concurrent tab edits, and permanent deletion.

**Independent Test**: Create designs, view dashboard, edit design, test concurrent tab save rejection, and delete design.

- [x] T016 [P] [US3] Implement design listing and dashboard UI in `src/app/(dashboard)/dashboard/page.tsx` displaying titles, thumbnails, and `last_opened_at` per `spec.md` (FR-014)
- [x] T017 [US3] Implement debounced auto-save and batched `design_elements` transaction upsert in `src/server/actions/auto-save.ts` citing `data-model.md` (`design_elements` fields: `design_id`, `type`, `field_key`, `pos_x`, `pos_y`, `width`, `height`, `rotation`, `z_index`, `styles`) per Principle VI
- [x] T018 [US3] Implement ~400px JPEG thumbnail generation and update to `designs.thumbnail_url` in `src/lib/rendering/thumbnail.ts` per Principle VI
- [x] T019 [US3] Implement optimistic concurrency version check (`updated_at`) returning 409 conflict and reload prompt on concurrent tab saves in `src/server/actions/auto-save.ts` per `spec.md` (FR-019)
- [x] T020 [US3] Implement design deletion action in `src/server/actions/delete-design.ts` cascade-deleting elements, assets, and storage files per `spec.md` (FR-016)

**Checkpoint**: User Story 3 fully functional and testable independently

---

## Phase 6: User Story 4 - Upload a Dataset File or Paste Data Text and Bulk-Export a ZIP (Priority: P3)

**Goal**: Enable bulk generation by uploading ephemeral CSV/TXT files or pasting text blocks (with delimiter auto-detection/splitting), mapping headers to placeholders, validating row counts, and downloading an asynchronous ZIP export with zero database persistence of recipient data.

**Independent Test**: Upload CSV and paste text rows, map columns, run bulk export, verify ZIP output, and confirm zero rows in database.

- [x] T021 [P] [US4] Implement ephemeral in-memory dataset parser for CSV/TXT uploads and pasted newline-separated text blocks (with comma/tab/pipe delimiter splitting) in `src/lib/datasets/parser.ts` per `spec.md` (FR-031–FR-033, FR-058)
- [x] T022 [P] [US4] Implement dataset row/column count validation and mismatch notification utility in `src/lib/datasets/validator.ts` per `spec.md` (FR-059–FR-060)
- [x] T023 [US4] Build export configuration UI in `src/components/export/ExportModal.tsx` supporting dataset upload, text paste, delimiter selection, and placeholder header mapping
- [x] T024 [US4] Implement asynchronous `export_jobs` worker and ZIP packaging utility using `jszip` in `src/server/actions/export-bulk.ts` citing `data-model.md` (`export_jobs` fields: `id`, `user_id`, `design_id`, `format`, `status`, `processed_count`, `total_count`, `filename_pattern`, `archive_url`, `expires_at`) per Principle VII

**Checkpoint**: User Story 4 fully functional and testable independently

---

## Phase 7: User Story 5 - Control Typography, Fonts, and Text Overflow (Priority: P4)

**Goal**: Allow users to upload custom fonts (`.ttf`/`.woff2`), pick web fonts, configure text alignment with center/middle bounding-box anchoring, and apply exact overflow modes (`shrink_to_fit`, `wrap`, `wrap_then_shrink`, `truncate`, `overflow`) with fallback support.

**Independent Test**: Upload custom font, apply overflow modes, test center/middle alignment anchoring and font fallback behavior.

- [x] T025 [P] [US5] Implement custom font upload action and storage in `src/server/actions/fonts.ts` citing `data-model.md` (`custom_fonts` fields: `id`, `user_id`, `name`, `file_url`) per `spec.md` (FR-038–FR-039)
- [x] T026 [US5] Implement font loading and shared text measurement handling with fallback behavior in `src/lib/rendering/font-loader.ts` per Principle V and `spec.md` (FR-054)
- [x] T027 [US5] Implement center/middle alignment bounding-box center anchoring and 5 overflow behavior modes in `src/lib/rendering/overflow.ts` per Principle V and `spec.md` (FR-041)

**Checkpoint**: User Story 5 fully functional and testable independently

---

## Phase 8: User Story 6 - Track Export Jobs and Rely on Automatic Cleanup (Priority: P5)

**Goal**: Provide real-time status tracking for export jobs (`pending` → `processing` → `completed`/`failed`), graceful server restart recovery for stuck jobs, and automatic 24–72 hour retention cleanup cron/utility.

**Independent Test**: Start bulk export, monitor status/progress, test server restart job recovery, and verify expired archive cleanup.

- [x] T028 [P] [US6] Implement export job status polling and progress UI in `src/components/export/ExportStatusModal.tsx` per `spec.md` (FR-048–FR-049)
- [x] T029 [US6] Implement startup recovery utility in `src/server/workers/recovery.ts` marking stuck "processing" jobs as failed per `spec.md` (FR-056)
- [x] T030 [US6] Implement scheduled retention cleanup cron/utility in `src/server/workers/cleanup.ts` removing expired export archives (`expires_at` past) and orphaned storage files per `spec.md` (FR-051)

**Checkpoint**: User Story 6 fully functional and testable independently

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Documentation updates, security hardening, quickstart test verification, and final integration testing.

- [x] T031 [P] Verify all database operations and storage endpoints enforce server-side ownership checks per Principle II
- [x] T032 [P] Implement cleanup handling when designs or datasets are deleted while exports run per `spec.md` (FR-057)
- [x] T033 Run quickstart validation scenarios from `specs/001-certificate-design-export/quickstart.md` end-to-end

---

## Dependencies & Execution Order

### Phase Dependencies
- **Setup (Phase 1)**: No dependencies - can start immediately.
- **Foundational (Phase 2)**: Depends on Phase 1 - BLOCKS all user stories.
- **User Stories (Phase 3+)**: All depend on Phase 2 completion.
  - US1 (P1) and US2 (P1) form the core MVP.
  - US3 (P2), US4 (P3), US5 (P4), and US6 (P5) build sequentially or in parallel.
- **Polish (Phase 9)**: Depends on all user stories being complete.

### Parallel Opportunities
- T002, T003 in Phase 1 can run in parallel.
- T004, T005, T006 in Phase 2 can run in parallel.
- Once Phase 2 completes, US1 and US2 can be built in parallel.
- Within US4, dataset parser (T021) and validator (T022) can be built in parallel with UI (T023).

---

**End of Tasks Document**  
*Generated by CertifiCat Tasks Workflow.*

---

## Phase 10: Convergence

- [ ] T034 Align text overflow style schema to `styles.overflow_behavior.mode` across `src/db/schema.ts`, `src/lib/rendering/text-measurement.ts`, `src/components/editor/CanvasEditor.tsx`, and `src/server/actions/export-single.ts` per Constitution V (contradicts)
- [ ] T035 Add automated unit and integration tests (Vitest) covering server-side ownership enforcement in `src/server/auth-guard.ts` and all 5 overflow modes in `src/lib/rendering/text-measurement.ts` under `tests/integration/` and `tests/unit/` per Constitution II & V (missing)
- [ ] T036 Implement authenticated storage serving route `src/app/api/storage/[...key]/route.ts` (enforcing user ownership) and editor page `src/app/(dashboard)/designs/[id]/page.tsx` wiring `CanvasEditor` to persisted designs per US2/AC1-AC4 (partial)
- [x] T037 Replace default Next.js landing page in `src/app/page.tsx` with CertifiCat entry/redirect to `/dashboard` or `/sign-in` per US1/AC3 (partial)

---

## Phase 11: Convergence

- [ ] T038 CRITICAL: Wire `measureTextWithFontFallback`, `createUserCustomFontLoader`, identical custom font byte loading (`@font-face` in backend SVG and browser `FontFace`), and `overflow_behavior`/`maxLines` forwarding across `src/server/actions/export-single.ts`, `src/lib/export/bulk-zip.ts`, `src/lib/rendering/thumbnail.ts`, and `src/components/editor/CanvasEditor.tsx` per Constitution V & FR-041/FR-045/FR-057 (contradicts)
- [ ] T039 Implement `GET`/`POST /api/images` (`src/app/api/images/route.ts`) with binary PNG/JPEG header validation and replace the raw URL input in `src/components/editor/CanvasEditor.tsx` with file upload and user-owned reusable `image_assets` picker per FR-021/FR-022 & contracts/api-spec.md (contradicts)
- [ ] T040 Align transactional mailer and base URL environment variable resolution in `src/lib/mailer.ts`, `src/lib/auth.ts`, and `src/lib/auth-client.ts` to read `AUTH_MAILER_*` and `NEXT_PUBLIC_BASE_URL` (with fallback to `SMTP_*` and `NEXT_PUBLIC_APP_URL`) per FR-004 & quickstart.md (contradicts)
- [ ] T041 Add inspector controls in `src/components/editor/CanvasEditor.tsx` for layer stacking order (`zIndex`), lock (`isLocked`), visibility (`isVisible`), built-in/custom font picker with `.ttf`/`.woff2` upload, `minFontSizePx`, and `maxLines` per FR-025 & FR-041/FR-044 (missing)
- [ ] T042 Add ephemeral dataset attachment and row-stepper preview controls in `src/components/editor/CanvasEditor.tsx` so users can step through dataset rows live on the canvas per FR-029 (missing)
- [ ] T043 Generate and persist an initial ~400px JPEG preview thumbnail via `generateAndSaveDesignThumbnail` on design creation in `src/app/api/designs/route.ts` per FR-014 & US3/AC1 (partial)
- [ ] T044 Wire startup stuck-job recovery and scheduled retention cleanup in `src/instrumentation.ts`, and add `Dockerfile`, `.dockerignore`, and `app` + dev mail-catcher services mounting `certificat_storage` in `compose.yaml` per Constitution I, FR-054/FR-059 & plan.md (missing)
- [ ] T045 Fix stale `elements` closure during pointer drag and add direct on-canvas resize handles in `src/components/editor/CanvasEditor.tsx` per FR-023 & US2/AC2 (partial)
