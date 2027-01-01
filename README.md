# KARO — your personal recruitment workspace

KARO answers one question every time you open it: **“What is happening with my applications, and what do I need to do next?”**

It is a dark-first, web-only workspace for internships and placements: every application, round, interview, deadline, resume snapshot, document, link, offer and reminder lives in one place. KARO only shows what you saved or scheduled — it never invents deadlines, rounds or recruiter messages, and it never contacts anyone for you.

## What you can do

- **Dashboard** — greeting, active application count, a “Needs attention” list with the reason for each item, what’s today, next 7 days, and recent changes.
- **Applications** — Quick Add (company + role required), card and list views, status pills, search, filters (type, priority, deadline), sorting, archive, trash, CSV/JSON export. Duplicate detection is advisory: you see a warning, but you can always save.
- **Application workspace** — one page per application with tabs for Overview, Timeline, Job description, Docs & links, Offer and Activity; quick status/priority changes; notes; archiving and trashing.
- **Rounds & timeline** — add rounds from common templates or manually, schedule/unschedule them (which creates or moves the linked calendar event and reminders), reorder, edit, delete, and complete a round with an optional “what happens next” handoff (existing round, new round, or nothing). Completing a round can advance an early-stage application to *Interviewing*.
- **Calendar** — month grid and agenda of scheduled rounds, custom events, deadlines and offer deadlines, with reschedule and delete. Deadlines are read-only and link back to their application.
- **Notifications & follow-ups** — in-app reminders for upcoming interviews/OA/next rounds, deadlines, offer deadlines, quiet applications and daily/weekly summaries. Per-type preferences for in-app and browser delivery. Browser notifications work while a KARO tab is open and permission is granted.
- **Job description extraction** — paste a JD, upload a PDF/DOCX/TXT file (including the JD dropped into an application), or save a JD URL (stored as a link only — never scraped). Extraction returns an editable draft: summary, skills, likely rounds. Nothing is written to the application until you review and apply it; the original JD text is always preserved separately. Uses an OpenAI-compatible endpoint if `OPENAI_API_KEY` is set, otherwise a deterministic local extractor.
- **Resumes, documents & links** — a resume library (PDF/DOCX/TXT/MD up to 10 MB) with one master; linking a resume to an application stores an immutable snapshot so the application always remembers the exact version used, even if the library entry is later renamed or removed. Private per-application documents and labeled links.
- **Offers** — record offer status, compensation, joining date, acceptance deadline and notes; pending offers past their deadline show as *Expired*; accepted offers can be archived.
- **Archive & Trash** — archiving keeps everything intact and restorable. Trash soft-deletes for 30 days, then purges automatically; items can be restored or permanently deleted earlier.
- **Settings** — name, timezone, focus and follow-up window; password change; notification preferences; browser permission + test notification; JSON/CSV export of your data.
- **Auth** — email + password (scrypt hashes), optional Google OAuth, optional password reset email via Resend, and a demo workspace button.

## Tech stack

- Next.js 16 (App Router) + React 19 + strict TypeScript
- Tailwind CSS v4 with a small dark “lime accent” design system
- SQLite via `better-sqlite3` (WAL, foreign keys, FTS5 search) — no external database
- Zod validation, opaque session cookies, scrypt passwords
- Vitest for service-level tests, Playwright for browser end-to-end tests

## Quick start

Requirements: Node.js 20.9+ (tested on Node 24) and npm.

```bash
npm install
cp .env.example .env.local      # optional for local use
npm run seed                    # creates data/karo.db and the demo workspace
npm run dev                     # http://localhost:3000
```

Sign in with the demo account (or set `KARO_ENABLE_DEMO=true` in `.env.local` to also show the **Open demo workspace** button on the sign-in page):

- Email: `demo@karo.local`
- Password: `DemoKaro!2026`

The demo workspace is seeded only when the demo account has no applications, so re-running `npm run seed` is safe. Demo mode is off by default in production builds unless `KARO_ENABLE_DEMO=true` is set explicitly.

### Production build

```bash
npm run build
npm run start
```

## Configuration

See `.env.example` for the full annotated list. For a local run only `KARO_DB_PATH` matters. A production deployment should set `KARO_APP_URL`; every integration (Google, Resend, OpenAI, the cron secret, demo mode) is opt-in.

| Variable | Purpose |
| --- | --- |
| `KARO_APP_URL` | Public URL used for OAuth redirects and reset links. Required in production; absolute links are never built from an untrusted Host header there |
| `KARO_DB_PATH` | SQLite file (default `./data/karo.db`) |
| `KARO_UPLOAD_DIR` | Private upload directory (default `./data/uploads`) |
| `KARO_COOKIE_SECURE` | `false` for plain http://localhost, unset/`true` on HTTPS |
| `KARO_ENABLE_DEMO` | Demo workspace. Development: on unless `false`. Production: off unless explicitly `true` |
| `KARO_TRUST_PROXY` | `true` only behind a reverse proxy that sets `X-Forwarded-For`/`-Proto`/`-Host` |
| `KARO_CRON_SECRET` | 24+ character secret that enables `/api/cron/reminders` (Authorization header only) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth (redirect URI `<KARO_APP_URL>/api/auth/google/callback`) |
| `RESEND_API_KEY` / `KARO_EMAIL_FROM` | Password reset emails |
| `KARO_SHOW_RESET_LINK` | Show the reset link in the UI when email isn’t configured (local/demo only) |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL` | OpenAI-compatible JD extraction; without a key the local extractor is used |

Secrets are read only on the server. Uploaded files are stored under opaque keys outside any public directory and are served only through `/api/documents/[id]`, which verifies ownership.

## Reminders

Reminders are materialised lazily whenever a user loads their dashboard or notifications (and when they request a manual refresh), so KARO works without a worker. Every reminder has a dedupe key, so repeated sweeps never create duplicates.

For hosts where nobody has a tab open when a reminder falls due, set `KARO_CRON_SECRET` (at least 24 characters, e.g. `openssl rand -hex 32`) and call the endpoint from any scheduler every few minutes. Send the secret only in the `Authorization` header; `?secret=` is ignored so it cannot leak into access logs.

```bash
curl -fsS -X POST -H "Authorization: Bearer $KARO_CRON_SECRET" \
  https://your-host.example/api/cron/reminders
```

The route responds 404 until a sufficiently long secret is configured and 401 for a missing or wrong header.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm run start` | Production build / server |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Vitest service tests against an in-memory SQLite database |
| `npm run test:e2e` | Playwright browser tests (starts its own server on port 3100 with a throwaway database) |
| `npm run seed` | Create the demo account/workspace if needed — **local development only; never run against a production database** (it creates `demo@karo.local` with a publicly known password) |
| `npm run backup` | Online, integrity-checked backup of SQLite + uploads into `data/backups/<timestamp>/` |
| `npm run backup -- <dir>` | Same, written to a directory you choose |

Run `npx playwright install chromium` once before the first end-to-end run.

## Project structure

```
src/
  app/
    (auth)/            login, register, forgot/reset password pages
    (app)/             authenticated pages: dashboard, applications, calendar, notifications,
                       resumes, archive, trash, settings
    api/               route handlers (thin validation/auth layer over services)
    onboarding/        first-run profile + timezone setup
  components/
    views/             page-level client views (data loading, modals, empty/loading states)
    workspace/         application workspace tabs and panels
    auth/              auth + onboarding forms
    AppShell.tsx       sidebar, mobile drawer/bottom nav, global search, unread + browser notifications
    ui.tsx             buttons, fields, modal, badges, empty states, loaders
  lib/
    db.ts              schema + migrations
    services/          applications, events (rounds/events/calendar), documents, jd, notifications,
                       users, dashboard
    session.ts, core.ts, reminders.ts, storage.ts, time.ts, validation helpers
    demo.ts            demo user + realistic seeded workspace
tests/
  karo.test.ts         service tests (CRUD, ownership, archive/trash, rounds, JD, offers, notifications, export)
  e2e/                 Playwright desktop + mobile journeys
scripts/
  seed.ts              demo seed entry point
  e2e-server.mjs       isolated production server for Playwright
```

## Design and behaviour notes

- **Timezone-aware** — timestamps are stored in UTC; deadlines, calendar days, reminders and summaries are computed in the user’s timezone (including DST via `date-fns-tz`).
- **Ownership** — every service call takes the authenticated user id and scopes reads/writes to it; cross-user access returns 404/403. CSRF protection requires same-origin requests for mutations.
- **No invented data** — unscheduled rounds are marked “Not scheduled yet”; deadlines can be “No deadline” or “Unknown”; JD summaries are drafts until saved.
- **Responsive** — desktop has a collapsible sidebar; mobile has a bottom navigation bar (Home, Apps, Calendar, Alerts, More) plus a slide-out drawer for the library and settings.
- **Accessibility** — skip link, focus-visible rings, labeled controls, dialogs with `aria-modal` and Escape-to-close, keyboard shortcut `/` focuses global search.

## Deployment notes

Build the Docker image and mount a persistent volume at `/app/data`:

```bash
docker build -t karo .
docker run -d --name karo -p 3000:3000 \
  -v karo-data:/app/data \
  -e KARO_APP_URL=https://karo.example.com \
  -e KARO_TRUST_PROXY=true \
  -e KARO_ENABLE_DEMO=false \
  -e KARO_CRON_SECRET="$(openssl rand -hex 32)" \
  karo
```

Terminate TLS at your reverse proxy; keep `KARO_COOKIE_SECURE` unset so cookies are `Secure` on HTTPS. Set `KARO_TRUST_PROXY=true` there so login rate limiting sees real client addresses and the proxy's `X-Forwarded-*` headers are trusted; leave it unset when KARO is exposed directly. `KARO_APP_URL` is required in production. Demo mode is off in production unless `KARO_ENABLE_DEMO=true` is set deliberately. The image runs as the unprivileged `node` user and ships a `HEALTHCHECK` against `/api/health` (it assumes the app listens on container port 3000). Do not copy the development `.env.local` to a server: in Docker it is excluded from the build context, and for non-Docker runs pass configuration through the process manager's environment (Next.js would otherwise load a stray `.env.local` and re-enable development settings such as demo mode). Never run `npm run seed` against a production database. Without Docker, run `npm ci && npm run build && npm run start` behind a process manager with `KARO_DB_PATH` and `KARO_UPLOAD_DIR` on persistent storage.

Before the first start, create the real account through `/register` (or Google sign-in once configured); no account exists until then. After starting, check `docker inspect --format '{{.State.Health.Status}}' karo` (or `GET /api/health` for non-Docker) and confirm it reports healthy / `{"ok":true}`.

### Backup and restore

Take a consistent backup while the app is running (SQLite's online backup API, then an `integrity_check` on the copy, then the upload directory). Run it with the same `KARO_DB_PATH` / `KARO_UPLOAD_DIR` as the server, or inside the container:

```bash
npm run backup -- /path/to/empty-backup-dir     # writes karo.db, uploads/, manifest.json
# docker exec karo npm run backup -- /app/data/backups/manual-1
```

Restore procedure (the app must be stopped so nothing writes during the swap):

1. `npm run backup` first if the current data may still be useful.
2. Stop the KARO process/container.
3. Copy `<backup>/karo.db` over `KARO_DB_PATH` and delete `karo.db-wal` / `karo.db-shm` next to it (they belong to the old database).
4. Replace `KARO_UPLOAD_DIR` with `<backup>/uploads/` if the backup contains it.
5. Start KARO and check `GET /api/health`; sign in and confirm applications and documents are present.

For Docker, perform steps 2-4 through a temporary container or bind mount while the `karo` container is stopped; the restored files must be owned by uid 1000 (the `node` user). Take the backup before stopping when possible (`docker exec karo npm run backup -- /app/data/backups/<name>`), since the script takes a consistent online snapshot while the app is running.

Backups are only as good as their off-host copies - ship them somewhere separate from the server. Uploaded files and the database must be restored together, because document rows point at stored file keys.

### Current deployment (1 January 2027)

KARO is running on the Windows host at `https://karo.tailcccbf3.ts.net` via Tailscale Funnel → `127.0.0.1:3000`.

- Image: `karo:1.0.0` built locally with the Dockerfile above; container `karo`, `restart unless-stopped`, healthy, volume `C:\Users\dhank\karo-deploy\data:/app/data`.
- Config: `C:\Users\dhank\karo-deploy\karo.env` (outside the repository; contains the generated `KARO_CRON_SECRET`). Values: `KARO_APP_URL=https://karo.tailcccbf3.ts.net`, `KARO_COOKIE_SECURE=true`, `KARO_TRUST_PROXY=true`, `KARO_ENABLE_DEMO=false`, `KARO_SHOW_RESET_LINK=false`.
- Public checks: `/api/health` 200, `/login` and `/register` 200, `POST /api/auth/demo` 404, `POST /api/cron/reminders` requires `Authorization: Bearer` (401 otherwise).
- Not configured: automated/off-host backups, scheduled reminders cron, Google OAuth, Resend email, OpenAI extraction. HSTS/CSP are not set (Tailscale Funnel does not add HSTS).
- Docker Desktop and Tailscale must be running on the host for the deployment to stay reachable.

## Known limitations

- Web-only; no native apps or push notifications when no tab is open (configure the cron endpoint plus an email provider if you need out-of-tab reach; email delivery for reminders themselves is not implemented in V1).
- Google sign-in, reset emails and AI extraction require credentials you supply; without them KARO uses password auth, on-screen reset links (when enabled) and the local JD extractor.
- The JD URL is stored as a link only; KARO never fetches job pages.
- SQLite is a single-node store; run one app instance per database file.
