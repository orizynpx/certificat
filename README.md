# CertifiCat

Self-hosted, Canva-style web application for designing personalized certificates, images, and PDFs and exporting them individually, selectively, or in bulk as a ZIP archive.

## Architecture & Tech Stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS v4
- **Authentication**: Better Auth (self-hosted email/password with email verification & password reset via Nodemailer; no social login or paywalls)
- **Database**: PostgreSQL + Drizzle ORM (`users`, `designs`, `design_elements`, `custom_fonts`, `image_assets`, `export_jobs` — zero database storage of recipient datasets)
- **Storage**: Local persistent storage (`STORAGE_ROOT`, Docker Named Volume `certificat_storage`) for `backgrounds`, `thumbnails`, `fonts`, `assets`, and temporary `exports`
- **Rendering & Packaging**: Shared deterministic text-measurement & overflow engine (`src/lib/rendering/overflow.ts`, `font-loader.ts`), `sharp`, `pdf-lib`, and `jszip`

## Local Development Setup

1. **Install dependencies**

   ```bash
   npm ci
   ```

2. **Configure environment variables**

   Copy `.env.example` to `.env` and update values as needed:

   ```bash
   cp .env.example .env
   ```

3. **Start PostgreSQL via Docker Compose**

   ```bash
   docker compose up -d
   ```

4. **Apply database migrations**

   ```bash
   npm run db:migrate
   ```

5. **Run the development server**

   ```bash
   npm run dev
   ```

   Open `http://localhost:3000`.

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle |
| `npm run start` | Start production server |
| `npm run lint` | Run ESLint |
| `npm run test` | Run unit, integration, and quickstart contract tests |
| `npm run db:generate` | Generate Drizzle SQL migrations |
| `npm run db:migrate` | Run Drizzle migrations against `DATABASE_URL` |
| `npm run db:push` | Push schema directly to PostgreSQL |
| `npm run db:studio` | Open Drizzle Studio |

## Specifications & Documentation

Feature specification, architecture plan, data model, API contracts, and quickstart validation guide live under `specs/001-certificate-design-export/`.
