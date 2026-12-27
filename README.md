# CertifiCat

Self-hosted, Canva-style web application for designing personalized certificates, images, and PDFs and exporting them individually, selectively, or in bulk as a ZIP archive.

## Architecture & Tech Stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS v4
- **Authentication**: Better Auth (self-hosted standard email/password login with password reset via Nodemailer; no social login or paywalls)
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
   docker compose up -d db
   ```

   For local host development only the database container is needed; the full
   containerized stack is described in the Deployment section below.

4. **Apply database migrations**

   ```bash
   npm run db:migrate
   ```

5. **Run the development server**

   ```bash
   npm run dev
   ```

   Open `http://localhost:3000`.

## Deployment (Docker Compose + Cloudflare Tunnel)

The full production stack is defined in `compose.yaml`:

- **`db`** — PostgreSQL on the private Docker bridge network, persisted in the `postgres_data` named volume. Its host port is bound to `127.0.0.1` only.
- **`app`** — Next.js production container built from `Dockerfile`, persisted in the `certificat_storage` named volume. Database migrations run automatically before the server starts.
- **`tunnel`** — optional `cloudflared` container exposing the app at your public hostname via `http://app:3000`.

1. **Configure `.env`**

   Copy `.env.example` to `.env` and set production values, including:

   ```env
   POSTGRES_USER=certificat_user
   POSTGRES_PASSWORD=replace-with-a-strong-password
   POSTGRES_DB=certificat_db

   NEXT_PUBLIC_APP_URL=https://certificat.tasktracker-uas-web.me
   BETTER_AUTH_URL=https://certificat.tasktracker-uas-web.me
   BETTER_AUTH_SECRET=replace-with-a-secure-random-32-char-secret

   AUTH_MAILER_SMTP_HOST=smtp.example.com
   AUTH_MAILER_SMTP_PORT=587
   AUTH_MAILER_USER=you@example.com
   AUTH_MAILER_PASS=your_smtp_password
   AUTH_MAILER_FROM=no-reply@example.com
   ```

   Compose automatically points the app's `DATABASE_URL` at the `db` service and sets `STORAGE_ROOT=/var/lib/certificat/storage`. `NEXT_PUBLIC_APP_URL` is inlined at build time, so rebuild the app image after changing it.

   If you do not have an SMTP server (for example for local/demo deployments), set `AUTH_MAILER_CONSOLE_MODE=true` instead of configuring SMTP. Password reset emails and links are then printed to the app container logs:

   ```env
   AUTH_MAILER_CONSOLE_MODE=true
   ```

   Watch the logs with `docker compose logs -f app`, request a password reset, and copy the reset link from the `[mailer:console]` log entry. Do not leave console mode enabled on a real public production server.

2. **Prepare the Cloudflare Tunnel files**

   If you do not already have a tunnel, create and route one with `cloudflared`:

   ```bash
   cloudflared tunnel login
   cloudflared tunnel create certificat
   cloudflared tunnel route dns --overwrite-dns certificat certificat.tasktracker-uas-web.me
   ```

   Copy your tunnel credentials JSON (for example
   `~/.cloudflared/<TUNNEL_ID>.json`) into `./cloudflared/`, then create
   `./cloudflared/config.yml` based on `./cloudflared/config.example.yml`:

   ```yaml
   tunnel: <TUNNEL_ID>
   credentials-file: /etc/cloudflared/<TUNNEL_ID>.json

   ingress:
     - hostname: certificat.tasktracker-uas-web.me
       service: http://app:3000
     - service: http_status:404
   ```

   Use `http://app:3000` (not `localhost`) because `cloudflared` runs in its own container. `cloudflared/config.yml` and `cloudflared/*.json` are gitignored. On the Linux server, make sure the credentials file is readable by the container user (for example `chmod 644` on the JSON and `chmod 755` on the directory). Stop any host-level `cloudflared` process using the same tunnel while the container tunnel is running.

3. **Build and start the stack**

   ```bash
   docker compose up -d --build
   ```

   To run only the database and app without the tunnel:

   ```bash
   docker compose up -d --build db app
   ```

4. **Verify**

   ```bash
   docker compose ps
   docker compose logs -f app tunnel
   ```

   The app waits for PostgreSQL to become healthy, applies Drizzle migrations from `drizzle/`, and then starts on port `3000` (bound to `127.0.0.1:3000` on the host and reachable by the tunnel as `http://app:3000`). Confirm the public hostname loads CertifiCat.

5. **Data persistence and updates**

   - `postgres_data` stores PostgreSQL data; `certificat_storage` stores backgrounds, thumbnails, fonts, assets, and temporary exports.
   - `docker compose down` stops containers while keeping both volumes. `docker compose down -v` permanently deletes all stored data.
   - After code or environment changes, rebuild and recreate with `docker compose up -d --build`.

## Cloudflare Tunnel Notes (Development)

If running `npm run dev` on the host behind the tunnel, include your hostname in `allowedDevOrigins` in `next.config.ts` so Next.js permits dev-asset and HMR WebSocket requests:

```ts
allowedDevOrigins: ["certificat.tasktracker-uas-web.me"],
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
