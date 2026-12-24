# Implementation Plan: CertifiCat Design & Export Platform

**Branch**: `001-certificate-design-export` | **Date**: 2026-12-24 | **Spec**: [specs/001-certificate-design-export/spec.md](specs/001-certificate-design-export/spec.md)

**Input**: Feature specification from `/specs/001-certificate-design-export/spec.md`

## Summary

Build CertifiCat, a self-hosted, Canva-style Next.js (TypeScript) web app for creating personalized certificate, image, and PDF designs with template backgrounds and placeholder layers. Supports user registration/auth via Better Auth (email-only with verification and reset), persistent project storage via PostgreSQL + Drizzle ORM, local persistent storage via Docker Named Volumes, shared frontend/backend text measurement & rendering parity, debounced auto-save with transactional batched upsert and ~400px JPEG thumbnails, ephemeral in-memory dataset parsing (supporting both CSV/TXT file uploads and pasted text input with delimiter splitting and row/column count validation) for bulk runs, and asynchronous background export jobs packaged as a ZIP archive with 24–72 hour retention cleanup.

## Technical Context

**Language/Version**: TypeScript 5.x / Node.js 20.x / Next.js 16.x (App Router)

**Primary Dependencies**: Next.js, React 19, Better Auth, Drizzle ORM, PostgreSQL driver (node-postgres), Canvas/PDF rendering library (e.g. `canvas` or `@react-pdf` / `pdfkit` / `sharp` for backend rendering parity), JSZip (for ZIP packaging), Nodemailer (for transactional auth emails).

**Storage**: PostgreSQL (with JSONB) for metadata, users, designs, design elements, custom fonts, export jobs. Local filesystem mounted via Docker Named Volumes for design template backgrounds, thumbnails, custom `.ttf`/`.woff2` fonts, and temporary export ZIP archives. Datasets (file uploads or pasted text) are parsed ephemerally in-memory and never stored in the database.

**Testing**: Vitest / Jest for unit and service tests, Playwright for end-to-end user journeys (auth, canvas editing, single/bulk export).

**Target Platform**: Docker + Docker Compose on Ubuntu 24.04 LTS, exposed publicly via Cloudflare Tunnel (`cloudflared`) over HTTPS. Tailscale for developer SSH/admin access.

**Project Type**: Full-stack web application (Next.js monolith / unified repository).

**Performance Goals**: <1.5s debounce auto-save; bulk export of 1,000 rows completed and downloadable within 15 minutes; <200ms p95 for dashboard and editor CRUD operations.

**Constraints**: Zero personal recipient data stored in the database (datasets parsed ephemerally in-memory per export job); server-side ownership enforcement on all read/update/delete operations; exact rendering parity between frontend canvas and backend renderer using shared font bytes and a deterministic measurement function; no artificial batch-size limits; no cloud BaaS / Supabase Storage.

**Scale/Scope**: Self-hosted single-tenant/personal workspaces (no team RBAC in v1); designed for hundreds of designs and multi-thousand-row bulk runs per user.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **Principle I (Self-Hosted Stack)**: PASS. Next.js TypeScript full-stack, Better Auth (email-only, no OAuth/Supabase), PostgreSQL + Drizzle ORM, local Docker Named Volumes, Docker Compose on Ubuntu 24.04 via Cloudflare Tunnel.
- **Principle II (Server-Side Authorization & Data Isolation)**: PASS. All read/update/delete operations on designs, assets, custom fonts, and export jobs enforce user ownership server-side.
- **Principle III (Minimal, Purpose-Built Data Model)**: PASS. Core tables: `users`, `designs`, `design_elements`, `custom_fonts`, `image_assets`, `export_jobs`. Ephemeral datasets stored in-memory only (zero database storage for recipient data; no `recipients` table, no `plan_tier`).
- **Principle IV (Canvas-Relative Coordinate Model)**: PASS. Geometry stored in intrinsic canvas pixels (`pos_x`, `pos_y`, `width`, `height`, `rotation`, `font_size_px`) relative to `canvas_width` x `canvas_height`.
- **Principle V (Rendering Parity)**: PASS. Shared deterministic text measurement function `(text, width, height, styles) -> { finalFontSize, lines[] }`, identical font bytes, center/middle bounding-box anchoring, exactly 5 overflow modes (`shrink_to_fit`, `wrap`, `wrap_then_shrink`, `truncate`, `overflow`).
- **Principle VI (Durable Auto-Save & Transactional Persistence)**: PASS. ~1.5s debounce, batched upsert in a single transaction, ~400px JPEG thumbnail generation, optimistic concurrency check ("reload to continue" on conflict).
- **Principle VII (Async Export Jobs & ZIP Packaging)**: PASS. Asynchronous execution via `export_jobs`, ZIP packaging for multi-row runs, single-page PDF at 96 DPI, `expires_at` auto-cleanup (24–72h).
- **Principle VIII (Scope Discipline)**: PASS. No email blasting, no crypto signatures/QR verification, no social logins, no paywalls/plan tiers, no merged multi-page PDF bulk export, no artificial batch caps.

## Project Structure

### Documentation (this feature)

```text
specs/001-certificate-design-export/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output (/speckit.plan command)
├── data-model.md        # Phase 1 output (/speckit.plan command)
├── quickstart.md        # Phase 1 output (/speckit.plan command)
├── contracts/           # Phase 1 output (/speckit.plan command)
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
src/
├── app/                 # Next.js App Router (auth, dashboard, editor, exports)
├── components/          # React components (Canvas editor, dashboard, forms)
├── db/                  # Drizzle ORM schema definitions and client connection
├── lib/                 # Shared core logic (deterministic text measurement, rendering, ZIP packaging)
├── services/            # Business logic (auth, design CRUD, export job worker, cleanup cron)
└── server/              # Server actions and API route handlers with ownership checks

tests/
├── contract/            # API and action contracts
├── integration/         # DB isolation and export pipeline tests
└── unit/                # Text measurement and overflow algorithm unit tests
```

**Structure Decision**: Next.js App Router monolith (`src/app`, `src/db`, `src/lib`, `src/services`, `src/server`) adhering strictly to the self-hosted Next.js TypeScript full-stack pattern.

## Complexity Tracking

*No violations — all design choices comply fully with Constitution v2.0.0.*
