# Research & Technical Decisions: CertifiCat Design & Export Platform

**Branch**: `001-certificate-design-export` | **Date**: 2026-12-24

## Overview

This document records technical research, architecture decisions, and rationale for implementing the CertifiCat design and export platform in Next.js (TypeScript) with PostgreSQL, Drizzle ORM, Better Auth, and local Docker Named Volume storage.

---

## 1. Shared Text Measurement & Rendering Parity (Principle V)

- **Decision**: Implement a pure TypeScript text-measurement and layout engine in `src/lib/rendering/` that runs identically in both browser (Canvas 2D / DOM text metrics) and Node.js backend (using node canvas / fontkit / PDFKit / measuring functions).
- **Rationale**: Rendering parity between preview and export is a non-negotiable core requirement. Sharing the exact same calculation function `(text, width, height, styles) -> { finalFontSize, lines[] }` and loading the exact same font file bytes ensures zero drift.
- **Alternatives Considered**:
  - *Alternative A*: Letting the browser render previews and headless browser (Puppeteer) render exports. Rejected because Puppeteer adds heavy container weight, slower execution for bulk jobs, and harder font-byte synchronization across environments.
  - *Alternative B*: Server-only rendering. Rejected because live interactive canvas feedback requires instant client-side preview.

---

## 2. Ephemeral Dataset Processing & Privacy (Zero DB Storage)

- **Decision**: Datasets (CSV/TXT files uploaded for bulk export runs) are parsed entirely in-memory during the export job execution. No dataset rows or recipient contact lists are ever inserted into PostgreSQL tables.
- **Rationale**: Personal data protection. Storing sensitive recipient lists or PII in database tables increases privacy exposure, GDPR compliance burden, and schema complexity. Ephemeral in-memory processing per job guarantees zero personal data footprint at rest.
- **Alternatives Considered**:
  - *Alternative C*: Storing dataset rows in a database table with an expiry. Rejected per user correction and privacy principles—datasets must never be persisted in the database.

---

## 3. Asynchronous Export Jobs & ZIP Packaging

- **Decision**: Multi-row bulk exports run asynchronously. The server creates an `export_jobs` record (`pending` → `processing` → `completed`/`failed`), spawns an async background worker (or Next.js server action task runner) that streams generated files into an in-memory or temp-file ZIP archive using `jszip`, writes the resulting ZIP to the Docker volume storage path, and updates the job status with `processed_count` and `expires_at` (48 hours).
- **Rationale**: Keeps HTTP request/response cycles responsive, avoids timeouts on large batches, and provides clear progress tracking and retention cleanup.
- **Alternatives Considered**:
  - *Alternative A*: Synchronous generation during HTTP request. Rejected because large datasets would cause gateway timeouts.
  - *Alternative B*: Redis + BullMQ worker queue. Rejected for v1 to keep infrastructure minimal (pure PostgreSQL + Node.js async task handling without requiring an extra Redis service in Docker Compose, maintaining simplicity).

---

## 4. Auto-Save & Optimistic Concurrency Control

- **Decision**: Editor changes are debounced (~1.5s). When triggering a save, the client sends the updated design metadata and elements; the server performs a batched upsert of `design_elements` inside a single PostgreSQL transaction (`BEGIN ... COMMIT`), updates `designs.last_opened_at`, renders a ~400px JPEG thumbnail stored to local storage / `designs.thumbnail_url`, and checks a version/updated_at timestamp for conflict detection (rejecting with a "reload to continue" prompt if another tab modified it first).
- **Rationale**: Prevents partial saves and database corruption while ensuring fast dashboard listing via thumbnails and safeguarding against multi-tab race conditions.
- **Alternatives Considered**:
  - *Alternative A*: Per-element auto-save. Rejected due to chatty network traffic and partial update risks.
  - *Alternative B*: Last-write-wins without version checks. Rejected because it causes silent data loss when editing in multiple tabs.

---

## 5. File Storage & Local Named Volumes

- **Decision**: All binary assets (template backgrounds, uploaded `.ttf`/`.woff2` custom fonts, image assets, ~400px thumbnails, and export ZIP archives) are stored on disk in structured subdirectories inside a Docker Named Volume (`certificat_storage`), accessed via secure path-resolution helpers that prevent directory traversal.
- **Rationale**: Fully aligns with self-hosted requirements, requires no external cloud buckets (S3/Supabase Storage), and ensures persistent data survives container restarts.
- **Alternatives Considered**:
  - *Alternative A*: Storing binary files directly in PostgreSQL BYTEA columns. Rejected because it bloats database backup sizes and degrades query performance.
