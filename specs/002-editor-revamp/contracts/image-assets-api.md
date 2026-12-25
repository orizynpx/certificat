# Contract: Image Asset Upload API

**Feature**: `002-editor-revamp` | **Route**: `POST /api/designs/{id}/image-assets` | **Date**: 2026-12-25

## Purpose

Upload an image file for a single image layer belonging to a user-owned design. Replaces the removed image URL input and the non-ownership-scoped `uploadImageAssetAction` path for editor image layers. There is deliberately no list/library endpoint: uploaded images are not offered as reusable cross-design assets.

## Authentication and Authorization

- Requires an authenticated Better Auth session (`requireAuth`).
- Requires `id` to be a valid design UUID owned by the authenticated user (`requireOwnedDesign(id, session.user.id)`).
- Cross-tenant or unknown designs return `404` (existence is not disclosed). Missing session returns `401`.
- Stored file is written only under `assets/<authenticatedUserId>/<uuid>.<ext>` using `resolveStoragePath`/`toStorageKey`; returned storage URLs are served only through the authenticated ownership-checked `GET /api/storage/[...key]` route.

## Request

```http
POST /api/designs/{id}/image-assets
Content-Type: multipart/form-data

file: <single image file>
```

- Field name: `file` (required, single `File`).
- Accepted formats: PNG, JPEG, WebP. Declared MIME type, file extension, and byte signature must agree; bytes must decode with `sharp` and expose positive width/height.
- Empty files, corrupt/truncated files, unsupported formats, missing files, and files larger than `MAX_IMAGE_LAYER_BYTES` (default 15 MiB) are rejected.

## Success Response — `201 Created`

```json
{
  "asset": {
    "id": "7f1c6a6e-2b5f-4f4e-9f1c-6a6e2b5f4f4e",
    "fileUrl": "assets/<userId>/<uuid>.png",
    "storageUrl": "/api/storage/assets/<userId>/<uuid>.png",
    "width": 1200,
    "height": 800,
    "mimeType": "image/png",
    "originalName": "seal.png",
    "sizeBytes": 48213
  }
}
```

- `fileUrl` is the persistent storage key to place in the new image layer's `content`.
- `storageUrl` is the authenticated URL the canvas uses for preview.
- `width`/`height` are natural pixel dimensions used only to compute the layer's initial intrinsic geometry.
- `originalName` is a display label only (persisted optionally as `styles.assetFileName`).

## Error Responses

| Status | Condition | Body |
|---|---|---|
| `400` | Missing file, empty file, invalid bytes, unsupported/corrupt image, missing dimensions | `{ "error": "Readable explanation." }` |
| `401` | No authenticated session | `{ "error": "Authentication required." }` |
| `404` | Invalid/missing design UUID or design not owned by caller | `{ "error": "Design not found." }` |
| `413` | File exceeds configured per-image size limit | `{ "error": "Image exceeds the 15 MiB limit..." }` |
| `500` | Storage/database failure | `{ "error": "Failed to upload image layer." }` |

On any failure after the file is written, the route unlinks the partial file before responding; on database insert failure no `image_assets` row remains.

## Lifecycle Contract

- One successful upload creates one `image_assets` row and one new storage key. The key is referenced by exactly the image layer created from that response.
- Deleting the layer via auto-save deletes the `image_assets` row and file once no design owned by the user references that key (inside/after the auto-save transaction).
- Deleting the design preserves the existing cascade/orphan cleanup in `deleteDesignAction`.
- Legacy image layers whose `content` is an external `http(s)` URL remain renderable read-only in the editor canvas if present from older designs; no API accepts an external URL for new layers, and export continues to ignore external image URLs.

## Client Rules

- Both the Add Layer → Image file chooser and canvas drag-and-drop call this endpoint with a `FormData` containing `file`.
- Client pre-validates MIME/extension and size for immediate feedback (target < 1 second), but the server validation above is authoritative.
- A layer is created only after a `201` response; failed requests display the server error and create no layer.
- No `<input>` for an image URL exists anywhere in the editor.
