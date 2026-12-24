# Interface Contracts: CertifiCat Design & Export Platform

**Branch**: `001-certificate-design-export` | **Date**: 2026-12-24

## Overview

This document specifies the internal server actions, API route contracts, and shared service interfaces for the CertifiCat platform. All endpoints enforce server-side user ownership checks against the authenticated session (Principle II).

---

## 1. Authentication API (Better Auth)

Better Auth handles authentication endpoints natively (`/api/auth/*`), supporting email/password registration with email verification and password reset via the configured transactional mailer.

- **POST /api/auth/sign-up/email**: Register new user (triggers verification email).
- **POST /api/auth/sign-in/email**: Authenticate user (requires verified email).
- **POST /api/auth/sign-out**: Terminate session.
- **POST /api/auth/request-password-reset**: Send password reset link.
- **POST /api/auth/reset-password**: Apply new password with valid token.

---

## 2. Designs API / Server Actions

### Design List
- **GET /api/designs**
- **Response** (200 OK):
  ```json
  {
    "designs": [
      {
        "id": "uuid",
        "title": "Certificate of Completion",
        "thumbnail_url": "/uploads/thumbnails/uuid.jpg",
        "canvas_width": 1920,
        "canvas_height": 1080,
        "updated_at": "2026-12-24T10:00:00.000Z",
        "last_opened_at": "2026-12-24T11:00:00.000Z"
      }
    ]
  }
  ```

### Create Design
- **POST /api/designs**
- **Content-Type**: `multipart/form-data`
- **Payload**: `background` (File: PNG or JPEG), `title` (string, optional)
- **Response** (201 Created): Returns newly created design object with intrinsic canvas dimensions.

### Update Design (Auto-Save)
- **PUT /api/designs/{id}**
- **Content-Type**: `application/json`
- **Payload**:
  ```json
  {
    "title": "Updated Title",
    "updated_at": "2026-12-24T10:00:00.000Z",
    "elements": [
      {
        "id": "uuid-or-temp-id",
        "type": "placeholder",
        "field_key": "recipient_name",
        "content": null,
        "pos_x": 100,
        "pos_y": 200,
        "width": 500,
        "height": 80,
        "rotation": 0,
        "z_index": 1,
        "is_locked": false,
        "is_visible": true,
        "styles": {
          "font_family": "Inter",
          "font_size_px": 36,
          "color": "#000000",
          "alignment": { "horizontal": "center", "vertical": "middle" },
          "overflow_behavior": { "mode": "shrink_to_fit", "min_font_size_px": 14 }
        }
      }
    ]
  }
  ```
- **Response** (200 OK): Updated design object + new `thumbnail_url`.
- **Conflict Response** (409 Conflict): Returned when `updated_at` does not match server version (concurrent edit in another tab), triggering the "reload to continue" prompt.

### Delete Design
- **DELETE /api/designs/{id}**
- **Response** (204 No Content): Permanently deletes design, elements, linked export jobs, and associated storage files.

---

## 3. Asset & Font Uploads

- **POST /api/fonts**: Upload `.ttf` or `.woff2` custom font. Multipart form-data with `font` file. Returns custom font object.
- **POST /api/images**: Upload static image overlay asset (`.png`, `.jpeg`). Multipart form-data with `image` file. Returns image asset object.

---

## 4. Export & Job Contracts

### Start Export Job
- **POST /api/designs/{id}/exports**
- **Content-Type**: `multipart/form-data`
- **Payload**:
  - `format`: `'png'` | `'jpeg'` | `'pdf'`
  - `filename_pattern`: string (e.g. `{recipient_name}_cert`)
  - `dataset_file`: File (CSV or delimited TXT, parsed ephemerally in-memory, zero DB storage)
  - `column_mapping`: JSON string mapping dataset column headers to design placeholder `field_key`s
  - `row_indices`: JSON array of integers (optional; if omitted, exports all rows)
- **Response** (202 Accepted):
  ```json
  {
    "job_id": "uuid",
    "status": "pending",
    "total_count": 50
  }
  ```

### Check Export Job Status
- **GET /api/exports/{jobId}**
- **Response** (200 OK):
  ```json
  {
    "id": "uuid",
    "status": "processing", // 'pending' | 'processing' | 'completed' | 'failed'
    "processed_count": 25,
    "total_count": 50,
    "error_message": null,
    "download_url": null // populated when completed
  }
  ```

### Download Export Archive
- **GET /api/exports/{jobId}/download**
- **Response** (200 OK): Binary stream of ZIP archive (`application/zip`) or 410 Gone if expired (`expires_at` passed).
