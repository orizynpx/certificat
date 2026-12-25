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

## Deployment & Cloudflare Tunnel Setup

To expose CertifiCat on a custom domain or subdomain (for example, `https://certificat.tasktracker-uas-web.me`) using `cloudflared`:

1. **Update `.env` with your public URL**

   Better Auth and the client SDK use `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` for origin checks, cookies, and email verification/reset links:

   ```env
   BETTER_AUTH_URL=https://certificat.tasktracker-uas-web.me
   NEXT_PUBLIC_APP_URL=https://certificat.tasktracker-uas-web.me
   ```

2. **Allow the hostname in `next.config.ts` (development mode only)**

   If running `npm run dev` behind the tunnel, include your hostname in `allowedDevOrigins` in `next.config.ts` so Next.js permits dev-asset and HMR WebSocket requests:

   ```ts
   allowedDevOrigins: ["certificat.tasktracker-uas-web.me"],
   ```

3. **Create and route the Cloudflare Tunnel**

   ```bash
   cloudflared tunnel login
   cloudflared tunnel create certificat
   cloudflared tunnel route dns certificat certificat.tasktracker-uas-web.me
   ```

   If the DNS record already exists for another tunnel, add `--overwrite-dns`:

   ```bash
   cloudflared tunnel route dns --overwrite-dns certificat certificat.tasktracker-uas-web.me
   ```

4. **Configure `cloudflared`**

   Create or update `~/.cloudflared/config.yml` (or a dedicated file such as `certificat.yml`, using `127.0.0.1:3000` on Windows to avoid IPv6 `::1` resolution issues):

   ```yaml
   tunnel: <TUNNEL_ID>
   credentials-file: <PATH_TO_CLOUDFLARED_DIR>/<TUNNEL_ID>.json

   ingress:
     - hostname: certificat.tasktracker-uas-web.me
       service: http://127.0.0.1:3000
     - service: http_status:404
   ```

5. **Start the app and tunnel**

   For production:

   ```bash
   npm run build
   npm run start
   ```

   Then run `cloudflared`:

   ```bash
   cloudflared tunnel run certificat
   # Or, if using a dedicated config file:
   cloudflared tunnel --config <PATH_TO_CONFIG_FILE> run certificat
   ```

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
