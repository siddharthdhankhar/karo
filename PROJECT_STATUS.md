# KARO — project status

Last verified: 1 January 2027 (deployment record added; application code unchanged since 30 December 2026)

**State: V1 is complete, security-hardened, deployment-readiness checked, and frozen.** No further feature development is planned for V1.

## Verification

| Check | Command | Result |
| --- | --- | --- |
| TypeScript (strict) | `npm run typecheck` | Pass, no errors |
| Production build | `npm run build` | Pass (all pages and API routes built) |
| Service + security tests | `npm test` | 32/32 passing (Vitest, in-memory SQLite) |
| Browser end-to-end | `npm run test:e2e` | 5/5 passing (Playwright Chromium, desktop 1440×900 + Pixel 7) |
| Online backup | `npm run backup -- <empty dir>` | Pass: `integrity_check ok`, single-file `karo.db` + `uploads/` + `manifest.json` |
| Pruned-runtime simulation | `next start` with `typescript` and `tsx` removed from `node_modules` | Starts, `/api/health` 200, `POST /api/auth/demo` 404 with a clean production env, `npm run backup` works |

The last full typecheck/build/test/E2E run happened before the final deployment-readiness pass. That pass changed only packaging and documentation (`Dockerfile`, `.dockerignore`, `.gitignore`, `scripts/backup.mjs` + its npm script, README/PROJECT_STATUS); no application source, schema or test code changed after the run.

The end-to-end suite starts its own production server on port 3100 with a throwaway database (`data/e2e.db`, `data/e2e-uploads`) and never touches the developer database.

## Deployment readiness findings (final pass)

- **Demo mode in production:** off by default. `demoEnabled()` requires `KARO_ENABLE_DEMO=true` explicitly when `NODE_ENV=production`; with no flag the endpoint returns 404 and sets no cookie. `KARO_ENABLE_DEMO` may only be turned on for a deliberate public demo instance. Never run `npm run seed` against production: it creates the demo account with a published password, which can sign in through the normal login form regardless of the demo-button setting.
- **`.env.local` is development-only:** Next.js loads it whenever the app starts from a directory that contains it, which overrides production defaults (demo on, non-secure cookies, reset link shown). It is excluded from git and from the Docker build context. Docker images contain no env files; non-Docker deployments must pass configuration through the process manager environment instead of copying `.env.local`.
- **Env-file ignore rules:** `.gitignore` and `.dockerignore` now ignore every `.env*` file except `.env.example`, so a stray `.env.production` cannot be committed or baked into an image.
- **Cron secret:** `/api/cron/reminders` accepts the secret only in the `Authorization: Bearer` header and stays hidden (404) unless `KARO_CRON_SECRET` is at least 24 characters.
- **No secrets in the tree:** no API keys, OAuth secrets, tokens or private keys are present. The only credential-like string is the demo password constant (`DemoKaro!2026`) in `src/lib/demo.ts`, which is public by design and documented below.
- **Docker runtime image:** contains `package.json`, production `node_modules`, `.next`, `next.config.ts`, `tsconfig.json` and `scripts/backup.mjs`; runs as the unprivileged `node` user; data lives on `/app/data`; `HEALTHCHECK` calls `http://127.0.0.1:3000/api/health`. The image was not built in this environment because no Docker CLI is available here - the first real `docker build` is a manual prerequisite.
- **Backup script:** `scripts/backup.mjs` is plain Node ESM and depends only on `better-sqlite3` (a production dependency), so `docker exec karo npm run backup -- /app/data/backups/<name>` works in the pruned image. It refuses to overwrite an existing backup directory.

## Mandatory manual prerequisites before going live

1. **DNS, TLS, reverse proxy.** Put KARO behind an HTTPS-terminating reverse proxy or load balancer. Send `Host`, `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host`; do not expose port 3000 directly to the internet. Redirect HTTP to HTTPS at the proxy.
2. **Build and run the Docker image on the target host or in CI** (first real build; not yet exercised here):
   ```bash
   docker build -t karo .
   docker run -d --name karo --restart unless-stopped -p 127.0.0.1:3000:3000 \
     -v karo-data:/app/data \
     -e KARO_APP_URL=https://karo.example.com \
     -e KARO_TRUST_PROXY=true \
     -e KARO_ENABLE_DEMO=false \
     -e KARO_CRON_SECRET="$(openssl rand -hex 32)" \
     karo
   ```
   Set `KARO_TRUST_PROXY=true` only when the proxy overwrites the forwarding headers; omit it when KARO is reached directly. Keep `KARO_COOKIE_SECURE` unset (or `true`); never set it to `false` in production.
3. **Persistent volume.** Mount a volume at `/app/data` (owned by uid 1000 / the `node` user). It holds `karo.db` and `uploads/`; both must survive container replacement. Run exactly one KARO container/process per database file.
4. **Verify production configuration after startup:**
   - `docker inspect --format '{{.State.Health.Status}}' karo` reports `healthy` (or `curl https://karo.example.com/api/health` returns `{"ok":true,...}`).
   - `curl -i -X POST https://karo.example.com/api/auth/demo` returns `404` and no `Set-Cookie` (demo disabled).
   - `GET /login` loads over HTTPS; registering or signing in returns a cookie with `Secure; HttpOnly; SameSite=Lax`.
   - `KARO_APP_URL` is the real public HTTPS origin, not `localhost`.
5. **Create the first real account** through `/register` (or Google sign-in once configured). There is no default admin account; nothing is seeded on a fresh production database. Do **not** run `npm run seed` in production.
6. **Schedule off-host backups** (host cron/systemd timer or orchestrator job), e.g. a daily `docker exec karo npm run backup -- /app/data/backups/$(date +%F)` followed by copying that directory off the host. Keep old backup directories from accumulating inside the volume unnoticed, and test one restore before launch (README "Backup and restore").
7. **Optional, only if wanted:**
   - **External reminder sweep:** schedule `curl -fsS -X POST -H "Authorization: Bearer $KARO_CRON_SECRET" https://karo.example.com/api/cron/reminders` every few minutes. In-app reminders work lazily without it whenever a user opens the app.
   - **Google sign-in:** set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and register the redirect URI `<KARO_APP_URL>/api/auth/google/callback`.
   - **Password reset email:** set `RESEND_API_KEY` and `KARO_EMAIL_FROM` (verified sender). Without it, no reset email is sent; `KARO_SHOW_RESET_LINK` does nothing in production.
   - **AI JD extraction:** set `OPENAI_API_KEY` (optional `OPENAI_BASE_URL`, `OPENAI_MODEL`). Without it the local extractor is used.
8. **Secrets handling.** Keep all production values in the orchestrator's secret store or host environment files outside the repository, with restrictive file permissions. Copy `.env.example` only as a reference. If you initialize git, make the first commit only after confirming no `.env*` file other than `.env.example` is staged. Rotate the cron secret and any integration keys if they were ever pasted into a shell history or ticket.
9. **Proxy-side hardening (recommended):** HSTS, a Content-Security-Policy, request body/rate limits and access-log redaction belong at the reverse proxy; the app does not set HSTS or CSP itself. Do not log the `Authorization` header of the cron request.

## Running locally

- `npm run dev` (development) or `npm run build && npm run start` (production build) on `http://localhost:3000`.
- Demo account after `npm run seed`: `demo@karo.local` / `DemoKaro!2026` (Aarav Mehta, Asia/Kolkata, 7 applications, 2 resumes, reminders, one archived application).
- The demo button on `/login` is hidden in production builds. Demo mode is on by default in development, off by default in production unless `KARO_ENABLE_DEMO=true`.
- Local `.env.local` currently contains `KARO_APP_URL=http://localhost:3000`, `KARO_COOKIE_SECURE=false`, `KARO_ENABLE_DEMO=true`, `KARO_SHOW_RESET_LINK=true` - development values only, never deploy this file.

## Implemented phases (V1, frozen)

1. **Applications** - full CRUD, Quick Add, card/list views, status pills, search (FTS5 + substring), filters, sorting, advisory duplicate warning, resume snapshot on creation, CSV/JSON export.
2. **Rounds & timeline** - rounds, scheduling linked to calendar events + reminders, reordering, editing, deleting, completion handoff, reopening, status auto-advance to *Interviewing*.
3. **Calendar & events** - month grid, agenda, day detail, event CRUD/reschedule, read-only deadline entries.
4. **Notifications & follow-ups** - lazy reminder sweep, deduped notifications, summaries, follow-up suggestions, per-type preferences, mark read/delete, browser notifications while a tab is open, optional cron endpoint.
5. **JD extraction** - text/file/URL sources, original JD preserved, editable draft, selective apply, optional OpenAI-compatible provider with deterministic local fallback.
6. **Resumes, docs & links** - resume library, private file storage, immutable per-application resume snapshots, application documents, labeled links.
7. **Offers, archive & trash** - offer CRUD with effective *Expired* status, archive/restore, 30-day trash, restore, permanent delete, empty trash.
8. **Settings & data** - profile/timezone/focus/follow-up window, password set/change (revokes other sessions), notification preferences, JSON/CSV export.
9. **Security & deployment** - scrypt hashes, hashed opaque session tokens, same-origin checks, per-user ownership checks, rate-limited auth, streaming body limits, hardened uploads/downloads, security headers, Dockerfile + health check, backup script, documented runbook.

## Known limitations / accepted V1 trade-offs

- Reminders are in-app plus browser notifications while a KARO tab is open; no reminder email/push delivery is implemented.
- No account deletion endpoint/UI in Settings.
- SQLite is single-node and auth rate limiting is in-process: run one app instance per database file.
- Restore is a documented manual, offline procedure (no automated restore command).
- Google sign-in, Resend email and OpenAI extraction are optional integrations and are unconfigured/untested here; in the current deployment they are left unconfigured (no password-reset email delivery).
- The Docker image is built locally as `karo:1.0.0` (see Current deployment); it is not published to any registry.
- Git repository initialized in `C:\Users\dhank\karo` (branch `main`); deployment configuration and data live outside the repository.

## Current deployment (1 January 2027)

- **Public URL:** `https://karo.tailcccbf3.ts.net` — Tailscale Funnel (TLS 1.3, Let's Encrypt cert) proxying to `http://127.0.0.1:3000`. No HTTP port 80 listener.
- **Container:** `karo` from local image `karo:1.0.0`, `restart unless-stopped`, healthy; port bound to `127.0.0.1:3000` only; volume `C:\Users\dhank\karo-deploy\data:/app/data`.
- **Production config:** `C:\Users\dhank\karo-deploy\karo.env` (outside git): `KARO_APP_URL=https://karo.tailcccbf3.ts.net`, `KARO_COOKIE_SECURE=true`, `KARO_TRUST_PROXY=true`, `KARO_ENABLE_DEMO=false`, `KARO_SHOW_RESET_LINK=false`, generated 64-hex `KARO_CRON_SECRET`.
- **Verified on the public URL:** `/api/health` 200, `/login` and `/register` 200, `POST /api/auth/demo` 404, `POST /api/cron/reminders` 401 without bearer token (also 401 with `?secret=`) and 200 with `Authorization: Bearer`. One real account was created through `/register`; `npm run seed` was not run.
- **Headers:** `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` present. HSTS and CSP are not set (Tailscale Funnel does not add HSTS; app code frozen).
- **Not set up (deliberately skipped):** automated backups/off-host copies and restore drill, scheduled reminders cron job (endpoint verified but no Task Scheduler job), optional integrations (Google OAuth, Resend, OpenAI).
- **Operational dependencies:** Docker Desktop + Tailscale must be running on this PC for the public URL to work; the PC must stay powered on and online. The deployment config/data directories are not in git.

## Useful files

- `README.md` - features, setup, configuration, deployment, backup/restore runbook.
- `.env.example` - annotated environment reference (no secret values).
- `Dockerfile`, `.dockerignore` - multi-stage image with pruned runtime, non-root user, `/app/data` volume, health check.
- `scripts/backup.mjs` - online SQLite + uploads backup (`npm run backup`).
- `scripts/seed.ts`, `scripts/e2e-server.mjs` - demo seed and isolated E2E server.
- `tests/karo.test.ts` - service tests; `tests/security.test.ts` - security regression tests; `tests/e2e/` - browser journeys.
