# KARO — your personal recruitment workspace

**Every application, round, interview, deadline, resume and reminder in one dark-first workspace.**

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)](https://github.com/WiseLibs/better-sqlite3)
[![Tests](https://img.shields.io/badge/tests-Vitest%20%2B%20Playwright-6E9F18)](#testing)

**[Live app](https://karo.tailcccbf3.ts.net)** · [Features](#what-you-can-do) · [Quick start](#quick-start) · [Architecture](#architecture) · [Security](#security--privacy) · [Deployment](#deployment)

KARO answers one question every time you open it: **“What is happening with my applications, and what do I need to do next?”**

It is a dark-first, web-only workspace for internships and placements: every application, round, interview, deadline, resume snapshot, document, link, offer and reminder lives in one place. KARO only shows what you saved or scheduled — it never invents deadlines, rounds or recruiter messages, and it never contacts anyone for you.

---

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

- **Next.js 16** (App Router) + **React 19** + strict **TypeScript**
- **Tailwind CSS v4** with a small dark “lime accent” design system
- **SQLite** via `better-sqlite3` (WAL, foreign keys, FTS5 search) — no external database
- **Zod** validation, opaque hashed session cookies, scrypt passwords
- **Vitest** for service/security tests, **Playwright** for browser end-to-end tests
- **Docker** multi-stage image (non-root runtime, health check, persistent `/app/data` volume)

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

## Architecture

KARO is a **modular monolith**: Next.js App Router route handlers are a thin validation/auth layer over typed service modules, which are the only code that touches SQLite.

```
Browser (React client views)
   │  same-origin fetch, opaque HttpOnly session cookie
   ▼
Next.js route handlers (app/api/**)      validation (Zod), auth, ownership, rate limits
   │
   ▼
Service modules (lib/services/**)        applications · events · documents · jd ·
   │                                     notifications · users · dashboard
   ▼
SQLite (better-sqlite3, WAL, FK)         FTS5 search · single file · online backup API
   + private upload directory            opaque file keys, never publicly served
```

- **Reminders** are materialised lazily on dashboard/notifications reads (with per-reminder dedupe keys), so KARO works without a background worker. An optional cron endpoint lets an external scheduler trigger the same sweep when nobody has a tab open.
- **Time** is stored in UTC and rendered in the user’s timezone (DST-aware via `date-fns-tz`).
- **JD extraction** is a provider boundary: an OpenAI-compatible endpoint when configured, otherwise a deterministic local extractor with the same output shape.
- **Uploads** are validated, stored under opaque keys and size-limited with streaming read caps; rejected uploads are cleaned up.

## Security & privacy

- **Auth:** scrypt password hashes; random opaque session tokens stored hashed; session cookies are `HttpOnly`, `SameSite=Lax` and `Secure` on HTTPS. Changing a password revokes all other sessions.
- **Authorization:** every service call is scoped to the authenticated user; cross-user access returns 404/403. Private documents are downloadable only through an ownership-checked route.
- **CSRF:** mutation requests must be same-origin.
- **Input limits:** Zod validation everywhere; streaming request body caps (JSON and multipart) before buffering.
- **Production defaults:** demo mode is off in production unless explicitly enabled; `KARO_APP_URL` is required and links are never derived from an untrusted Host header; forwarded headers are trusted only with `KARO_TRUST_PROXY=true`; the cron secret is accepted only via `Authorization: Bearer` (never a query string) and is disabled unless ≥ 24 characters.
- **Headers:** `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`.

## Testing

```bash
npm run typecheck       # strict TypeScript
npm test                # Vitest: service tests + security regression tests
npm run test:e2e        # Playwright (desktop + Pixel 7 mobile); needs `npx playwright install chromium` once
```

The end-to-end suite starts its own production server on port 3100 with a throwaway database (`data/e2e.db`, `data/e2e-uploads`) and never touches the developer database.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm run start` | Production build / server |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Vitest service tests against an in-memory SQLite database |
| `npm run test:e2e` | Playwright browser tests (starts its own server on port 3100 with a throwaway database) |
| `npm run seed` | Create the demo account/workspace if needed — **local development only; never run against a production database** |
| `npm run backup` | Online, integrity-checked backup of SQLite + uploads into `data/backups/<timestamp>/` |
| `npm run backup -- <dir>` | Same, written to a directory you choose |

## Deployment

The included `Dockerfile` builds a slim runtime image that runs as the unprivileged `node` user, exposes port 3000, ships a `HEALTHCHECK` against `/api/health`, and keeps all persistent state in `/app/data`:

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

Terminate TLS at your reverse proxy; keep `KARO_COOKIE_SECURE` unset so cookies are `Secure` on HTTPS. Set `KARO_TRUST_PROXY=true` only behind a proxy that overwrites `X-Forwarded-*`, and leave it unset when KARO is exposed directly. `KARO_APP_URL` is required in production. Demo mode is off in production unless `KARO_ENABLE_DEMO=true` is set deliberately. Do not copy the development `.env.local` to a server: in Docker it is excluded from the build context, and for non-Docker runs pass configuration through the process manager's environment. Never run `npm run seed` against a production database. Without Docker, run `npm ci && npm run build && npm run start` behind a process manager with `KARO_DB_PATH` and `KARO_UPLOAD_DIR` on persistent storage.

Before the first start, create the real account through `/register` (or Google sign-in once configured); no account exists until then. After starting, check `docker inspect --format '{{.State.Health.Status}}' karo` (or `GET /api/health` for non-Docker) and confirm it reports healthy / `{"ok":true}`.

### Reminders cron

For hosts where nobody has a tab open when a reminder falls due, set `KARO_CRON_SECRET` (at least 24 characters, e.g. `openssl rand -hex 32`) and call the endpoint from any scheduler every few minutes. Send the secret only in the `Authorization` header; `?secret=` is ignored so it cannot leak into access logs.

```bash
curl -fsS -X POST -H "Authorization: Bearer $KARO_CRON_SECRET" \
  https://your-host.example/api/cron/reminders
```

The route responds 404 until a sufficiently long secret is configured and 401 for a missing or wrong header.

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

For Docker, perform steps 2–4 through a temporary container or bind mount while the `karo` container is stopped; the restored files must be owned by uid 1000 (the `node` user). Take the backup before stopping when possible (`docker exec karo npm run backup -- /app/data/backups/<name>`), since the script takes a consistent online snapshot while the app is running.

Backups are only as good as their off-host copies — ship them somewhere separate from the server. Uploaded files and the database must be restored together, because document rows point at stored file keys.

### Current deployment

KARO is self-hosted and currently reachable at **https://karo.tailcccbf3.ts.net** (Tailscale Funnel → Docker container on a Windows host). The deployment is not configured with automated backups, a scheduled reminders cron, Google OAuth, Resend email or an OpenAI key, and it does not set HSTS or CSP headers. See [`PROJECT_STATUS.md`](PROJECT_STATUS.md) for the full verification record.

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
  security.test.ts     security regression tests
  e2e/                 Playwright desktop + mobile journeys
scripts/
  seed.ts              demo seed entry point
  e2e-server.mjs       isolated production server for Playwright
  backup.mjs           online SQLite + uploads backup
```

## Design and behaviour notes

- **Timezone-aware** — timestamps are stored in UTC; deadlines, calendar days, reminders and summaries are computed in the user’s timezone (including DST via `date-fns-tz`).
- **Ownership** — every service call takes the authenticated user id and scopes reads/writes to it; cross-user access returns 404/403. CSRF protection requires same-origin requests for mutations.
- **No invented data** — unscheduled rounds are marked “Not scheduled yet”; deadlines can be “No deadline” or “Unknown”; JD summaries are drafts until saved.
- **Responsive** — desktop has a collapsible sidebar; mobile has a bottom navigation bar (Home, Apps, Calendar, Alerts, More) plus a slide-out drawer for the library and settings.
- **Accessibility** — skip link, focus-visible rings, labeled controls, dialogs with `aria-modal` and Escape-to-close, keyboard shortcut `/` focuses global search.

## Known limitations

- Web-only; no native apps or push notifications when no tab is open (configure the cron endpoint plus an email provider if you need out-of-tab reach; email delivery for reminders themselves is not implemented in V1).
- Google sign-in, reset emails and AI extraction require credentials you supply; without them KARO uses password auth, on-screen reset links (when enabled) and the local JD extractor.
- The JD URL is stored as a link only; KARO never fetches job pages.
- SQLite is a single-node store; run one app instance per database file.
