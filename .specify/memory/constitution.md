<!--
Sync Impact Report
==================
Version change: 1.0.0 -> 2.0.0
Bump type: MAJOR
Rationale: Principle III was redefined (the data model moved from `certificates` /
`placeholders` to `designs` / `design_elements` / `custom_fonts` / `datasets` /
`export_jobs`), and the product framing moved from certificate-only authoring to a
Canva-style bulk certificate/image/PDF design tool. This is a backward-incompatible
redefinition of an existing principle, which outweighs the MINOR-level additions.

Modified principles:
  - I. Self-Hosted Stack (NON-NEGOTIABLE) -> I. Self-Hosted Stack (NON-NEGOTIABLE)
    (expanded storage scope; Better Auth owns auth columns/sessions)
  - II. Server-Side Authorization & Data Isolation (NON-NEGOTIABLE)
    (resource list now designs, custom fonts, datasets, export jobs)
  - III. Minimal Data Model -> III. Minimal, Purpose-Built Data Model
    (redefined: new core table set; `recipients` still forbidden)
  - V. Scope Discipline -> VIII. Scope Discipline
    (adds `plan_tier` gating to the out-of-scope list)

Added principles:
  - IV. Canvas-Relative Coordinate Model
  - V. Rendering Parity (NON-NEGOTIABLE)
  - VI. Durable Auto-Save & Transactional Persistence
  - VII. Async Export Jobs & ZIP Packaging

Removed principles:
  - IV. ZIP-Packaged Bulk Export (superseded by VII. Async Export Jobs & ZIP Packaging)

Added sections:
  - None (existing sections expanded)

Removed sections:
  - None

Follow-up TODOs:
  - None
-->

# CertifiCat Constitution

## Core Principles

### I. Self-Hosted Stack (NON-NEGOTIABLE)

The application MUST be built as a full-stack Next.js (TypeScript) project. Authentication
and authorization MUST use self-hosted Better Auth with email-only credentials: no Google,
Facebook, or other OAuth/social providers, and no Supabase. Better Auth MUST own its
authentication columns and session management (the `users` table MUST NOT carry OAuth fields
or a `plan_tier`). Persistence MUST use PostgreSQL (with JSONB support) accessed through
Drizzle ORM. Template images, thumbnails, custom `.ttf`/`.woff2` fonts, and temporary export
archives MUST be stored on local persistent storage mounted via Docker Named Volumes; no cloud
BaaS or object storage (Supabase Storage or equivalent) is permitted. The runtime MUST be
Docker + Docker Compose on Ubuntu 24.04 LTS exposed publicly via Cloudflare Tunnel
(`cloudflared`) over HTTPS. Tailscale is permitted only for developer SSH/administrative
access and MUST NOT be part of the application runtime.

Rationale: CertifiCat is explicitly self-hosted and owned by its operator. A fixed,
auditable, cloud-independent stack guarantees portability, predictable operations, and no
vendor lock-in.

### II. Server-Side Authorization & Data Isolation (NON-NEGOTIABLE)

Every read, update, and delete of a user's `designs`, `design_elements`, `custom_fonts`,
`datasets`, and `export_jobs`, including their stored assets, MUST be authorized server-side
against the authenticated user. A user MUST only be able to access their own resources;
cross-tenant access MUST be denied server-side regardless of client behavior. Authorization
checks MUST NOT rely solely on client-side guards or UI hiding. Any endpoint, server action,
or route handler that touches user-owned data MUST verify ownership before performing the
operation.

Rationale: CertifiCat stores user-submitted designs, datasets, and assets on shared
infrastructure. Server-enforced ownership is the primary defense against data leakage and
unauthorized modification.

### III. Minimal, Purpose-Built Data Model

The database schema MUST remain minimal and purpose-built. Core tables are `users` (no
`plan_tier`, no OAuth fields), `designs`, `design_elements`, `custom_fonts`, `datasets`, and
`export_jobs`.

- `design_elements` MUST be a unified layer table supporting `placeholder`, `static_text`,
  and `image` element types, with per-element `styles` stored as JSONB.
- `datasets` MUST support `csv`, `txt`, and `form` sources, storing `rows_data` and
  `column_mapping` as JSONB.
- `export_jobs` MUST model asynchronous rendering and MUST carry an `expires_at` timestamp for
  automatic cleanup after 24–72 hours.

The system MUST NOT create a standalone `recipients` table for contact management, and
recipient contact lists MUST NOT be persisted as a standalone domain entity.

Rationale: A small, explicit schema reduces attack surface, simplifies migrations, and
enforces the boundary that CertifiCat is a design-and-export tool, not a CRM.

### IV. Canvas-Relative Coordinate Model

Element geometry MUST be stored relative to the design's intrinsic `canvas_width` x
`canvas_height`. Specifically, `pos_x`, `pos_y`, `width`, `height`, and `font_size_px` MUST be
persisted in intrinsic canvas units, and the frontend MUST scale them visually to the rendered
canvas size. Absolute screen-pixel coordinates and viewport-dependent units MUST NOT be
persisted.

Rationale: Intrinsic-unit geometry guarantees that a design renders identically at any
display size and at export time, and keeps exports independent of the editor's viewport.

### V. Rendering Parity (NON-NEGOTIABLE)

Frontend canvas rendering and backend export rendering MUST produce identical text layout.
- A single deterministic text-measurement function with the signature
  `(text, width, height, styles) -> { finalFontSize, lines[] }` MUST be shared by both the
  frontend and the backend. Duplicated or divergent measurement implementations are
  forbidden.
- The frontend and backend MUST use the identical font files (same bytes) for any given
  render.
- When `styles` specify `center` horizontal alignment and `middle` vertical alignment, text
  MUST be anchored from the bounding-box center.
- Overflow handling MUST be driven by `styles.overflow_behavior.mode`, and the supported modes
  MUST be exactly: `shrink_to_fit`, `wrap`, `wrap_then_shrink`, `truncate`, and `overflow`.
  New modes MUST NOT be introduced without amending this constitution.

Rationale: Any divergence between preview and export silently corrupts personalized output at
scale, which is the product's core value. Shared code and shared font bytes are the only
reliable way to guarantee parity.

### VI. Durable Auto-Save & Transactional Persistence

Editor saves MUST be debounced at roughly 1.5 seconds of inactivity. A save MUST persist all
pending `design_elements` changes as a batched upsert inside a single database transaction.
Each save MUST also produce a roughly 400px JPEG thumbnail and write its location to
`designs.thumbnail_url`. Saves MUST NOT emit per-element round-trips or leave the design and
its elements in a partially updated state.

Rationale: Batched transactional writes prevent corruption and partial saves, while the
thumbnail keeps design listings fast without re-rendering full canvases.

### VII. Async Export Jobs & ZIP Packaging

Bulk export MUST run asynchronously through `export_jobs` and MUST be packaged as a ZIP
archive. Multi-page merged PDF export for bulk runs is explicitly out of scope for v1 and MUST
NOT be implemented. Single-certificate and selective/subset exports are supported and MAY
produce individual files. Export artifacts MUST honor `expires_at` cleanup (24–72 hours) and
MUST be removed from storage when expired.

Rationale: Asynchronous jobs keep the request path responsive for large batches, and ZIP
avoids ambiguous pagination while keeping artifacts individually usable.

### VIII. Scope Discipline

CertifiCat v1 MUST NOT include any of the following: bulk email sending or automated
distribution; certified or cryptographic digital signatures; QR-code verification; social
logins (Google, Facebook); paywalls, `plan_tier` gating, or artificial limits on batch sizes;
or merged multi-page PDF export for bulk runs. The application MUST NOT impose artificial
batch-size caps.

Rationale: v1 is a focused design-and-export tool. Features outside this boundary dilute
scope, add security burden, and contradict the self-hosted, uncapped product promise.

## Technology, Deployment & Data Standards

- **Framework**: Next.js (TypeScript), full-stack.
- **Auth**: Better Auth, self-hosted, email-only, owning auth columns and sessions. No
  OAuth/social providers, no Supabase.
- **Database & ORM**: PostgreSQL (with JSONB) + Drizzle ORM. Core tables: `users`,
  `designs`, `design_elements`, `custom_fonts`, `datasets`, `export_jobs`.
- **Element types**: `placeholder`, `static_text`, `image` unified in `design_elements` with
  JSONB `styles`.
- **Dataset sources**: `csv`, `txt`, `form`, with JSONB `rows_data` and `column_mapping`.
- **File storage**: local persistent storage via Docker Named Volumes for templates,
  thumbnails, custom `.ttf`/`.woff2` fonts, and temporary export archives. No cloud BaaS /
  Supabase Storage.
- **Deployment**: Docker + Docker Compose on Ubuntu 24.04 LTS, exposed publicly via
  Cloudflare Tunnel (`cloudflared`) with HTTPS. Tailscale is developer-only SSH/admin access
  and is not part of the app runtime.
- **Scope boundaries (v1)**: no bulk email/automated distribution; no certified/cryptographic
  signatures or QR verification; no social logins; no paywalls or `plan_tier` gating; no
  merged multi-page PDF bulk export (bulk exports MUST be ZIP); no artificial batch-size
  limits.

## Development Workflow & Quality Gates

- All feature work MUST demonstrate compliance with Principles I–VIII before merge.
- Changes touching user-owned data access MUST include a test or check proving server-side
  ownership enforcement (Principle II).
- Schema changes MUST be reviewed against Principle III and MUST NOT introduce a `recipients`
  table, a `plan_tier` column, or standalone recipient-contact storage without a
  constitutional amendment.
- Editor and renderer changes MUST be reviewed against Principles IV and V; any new overflow
  mode or geometry unit requires an amendment.
- Save-path changes MUST be reviewed against Principle VI (debounced, single-transaction
  batched upsert plus thumbnail).
- Export changes MUST be reviewed against Principle VII (async job, ZIP for bulk, expiry
  cleanup).
- Any proposed feature inside the v1 out-of-scope list MUST be rejected or require a formal
  amendment to this constitution.

## Governance

This constitution supersedes other development practices where they conflict.

- **Amendments**: Changes MUST be proposed via an explicit constitution amendment, documented
  with rationale, and recorded in this file with an updated version and date.
- **Versioning**: Follow semantic versioning. MAJOR for backward-incompatible governance or
  principle removals/redefinitions; MINOR for added principles or materially expanded
  guidance; PATCH for clarifications, wording fixes, and non-semantic refinements.
- **Compliance**: Every review MUST verify compliance with this constitution. Non-compliant
  changes MUST be blocked or explicitly amended. Complexity and scope additions must be
  justified against the v1 scope boundaries.
- **Guidance**: Runtime development guidance (agent instructions, README) MUST remain
  consistent with this constitution.

**Version**: 2.0.0 | **Ratified**: 2026-12-21 | **Last Amended**: 2026-12-21
