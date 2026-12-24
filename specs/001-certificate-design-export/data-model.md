# Data Model: CertifiCat Design & Export Platform

**Branch**: `001-certificate-design-export` | **Date**: 2026-12-24

## Overview

This document defines the database schema for PostgreSQL using Drizzle ORM, adhering strictly to Constitution v2.0.0 (minimal data model, Better Auth ownership of auth tables, intrinsic canvas geometry, ephemeral datasets, and server-side ownership enforcement).

---

## Entity-Relationship Diagram (Conceptual)

```text
[users] (Managed by Better Auth)
  │
  ├─< [designs] (1 : N)
  │     ├─< [design_elements] (1 : N)
  │     ├─< [image_assets] (1 : N)
  │     └─< [export_jobs] (1 : N)
  │
  ├─< [custom_fonts] (1 : N)
  └─< [image_assets] (1 : N)

[datasets] (Ephemeral / In-Memory only — ZERO database storage)
```

---

## Core Tables

### 1. `users` (Better Auth Managed)
*Note: Better Auth owns auth columns, sessions, accounts, and credentials. The `users` table contains no `plan_tier` and no OAuth fields.*

- `id`: `text` (Primary Key)
- `email`: `text` (Unique, Not Null)
- `email_verified`: `boolean` (Not Null, Default `false`)
- `password_hash`: `text` (Nullable for social — though social is disabled, Better Auth schema compatibility maintained)
- `created_at`: `timestamp` (Not Null)
- `updated_at`: `timestamp` (Not Null)

---

### 2. `designs`
Represents a user-owned design document.

- `id`: `uuid` (Primary Key, Default `gen_random_uuid()`)
- `user_id`: `text` (Foreign Key referencing `users.id`, Not Null, Index)
- `title`: `text` (Not Null, Default `"Untitled Design"`)
- `background_url`: `text` (Not Null — path to background template PNG/JPEG in storage)
- `canvas_width`: `integer` (Not Null — intrinsic pixel width)
- `canvas_height`: `integer` (Not Null — intrinsic pixel height)
- `thumbnail_url`: `text` (Nullable — path to ~400px JPEG preview thumbnail)
- `updated_at`: `timestamp` (Not Null — used for optimistic concurrency check)
- `last_opened_at`: `timestamp` (Not Null, Default `now()`)
- `created_at`: `timestamp` (Not Null, Default `now()`)

---

### 3. `design_elements`
Unified layer table supporting placeholders, static text, and image overlays.

- `id`: `uuid` (Primary Key, Default `gen_random_uuid()`)
- `design_id`: `uuid` (Foreign Key referencing `designs.id` on delete cascade, Not Null, Index)
- `type`: `text` (`'placeholder'` | `'static_text'` | `'image'`, Not Null)
- `field_key`: `text` (Nullable — required when `type === 'placeholder'`)
- `content`: `text` (Nullable — literal text for `static_text` or asset reference for `image`)
- `pos_x`: `real` (Not Null — intrinsic canvas coordinate X)
- `pos_y`: `real` (Not Null — intrinsic canvas coordinate Y)
- `width`: `real` (Not Null — intrinsic width)
- `height`: `real` (Not Null — intrinsic height)
- `rotation`: `real` (Not Null, Default `0` — in degrees)
- `z_index`: `integer` (Not Null, Default `0`)
- `is_locked`: `boolean` (Not Null, Default `false`)
- `is_visible`: `boolean` (Not Null, Default `true`)
- `styles`: `jsonb` (Not Null — typography, font family, font size, color, alignment, overflow behavior configuration)
- `created_at`: `timestamp` (Not Null, Default `now()`)
- `updated_at`: `timestamp` (Not Null)

---

### 4. `custom_fonts`
User-uploaded custom fonts (`.ttf` or `.woff2`).

- `id`: `uuid` (Primary Key, Default `gen_random_uuid()`)
- `user_id`: `text` (Foreign Key referencing `users.id`, Not Null, Index)
- `name`: `text` (Not Null — display font family name)
- `file_url`: `text` (Not Null — path to stored font file on disk)
- `created_at`: `timestamp` (Not Null, Default `now()`)

---

### 5. `image_assets`
User-uploaded static image overlays.

- `id`: `uuid` (Primary Key, Default `gen_random_uuid()`)
- `user_id`: `text` (Foreign Key referencing `users.id`, Not Null, Index)
- `file_url`: `text` (Not Null — path to stored image file on disk)
- `created_at`: `timestamp` (Not Null, Default `now()`)

---

### 6. `export_jobs`
Tracks asynchronous bulk export runs and their artifacts.

- `id`: `uuid` (Primary Key, Default `gen_random_uuid()`)
- `user_id`: `text` (Foreign Key referencing `users.id`, Not Null, Index)
- `design_id`: `uuid` (Foreign Key referencing `designs.id` on delete cascade, Not Null)
- `format`: `text` (`'png'` | `'jpeg'` | `'pdf'`, Not Null)
- `status`: `text` (`'pending'` | `'processing'` | `'completed'` | `'failed'`, Not Null, Default `'pending'`)
- `processed_count`: `integer` (Not Null, Default `0`)
- `total_count`: `integer` (Not Null, Default `0`)
- `filename_pattern`: `text` (Not Null, Default `"{recipient_name}"`)
- `archive_url`: `text` (Nullable — path to generated ZIP file on disk)
- `error_message`: `text` (Nullable)
- `expires_at`: `timestamp` (Not Null — timestamp 24–72h in future for cleanup cron)
- `created_at`: `timestamp` (Not Null, Default `now()`)
- `updated_at`: `timestamp` (Not Null)

---

## Ephemeral / In-Memory Data Structures (Non-Persistent)

Per Constitution and user clarification, **datasets contain personal data and are NEVER stored in the database**. They exist only ephemerally during an export job:

- **Dataset Row / Payload**: Parsed in-memory from uploaded CSV/TXT files during an export request.
- **Column Mapping**: Transient dictionary `{ [placeholderFieldKey]: csvColumnHeader }` passed alongside the export job request and processed on the fly.
