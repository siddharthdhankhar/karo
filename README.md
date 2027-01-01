# KARO

**A dark-first personal recruitment workspace — every application, round, deadline, resume and reminder in one place.**

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)](https://github.com/WiseLibs/better-sqlite3)
[![Tests](https://img.shields.io/badge/tests-Vitest%20%2B%20Playwright-6E9F18)](#testing)

**[Live app](https://karo.tailcccbf3.ts.net)** · [Features](#features) · [Tech stack](#tech-stack) · [Run locally](#run-locally)

---

## What it is

Job hunting for internships and placements quickly turns into a mess of tabs, spreadsheets and half-remembered dates. KARO replaces that with one focused workspace that always answers:

> **“What is happening with my applications, and what do I need to do next?”**

It never invents deadlines or contacts recruiters for you — it only surfaces what you actually saved or scheduled.

## Features

- **Dashboard** — active applications, a “Needs attention” list with reasons, what’s today, the next 7 days and recent changes.
- **Applications** — Quick Add, card/list views, statuses, search/filters/sort, advisory duplicate detection, CSV/JSON export.
- **Application workspace** — rounds and timeline, notes, job description, documents and links, offer details and activity history in one page.
- **Rounds & calendar** — template rounds, scheduling linked to calendar events and reminders, completion handoff, month and agenda views.
- **Reminders & notifications** — in-app and browser notifications for interviews, deadlines, quiet applications and summaries.
- **Job description extraction** — paste, upload or save a JD URL; get an editable draft of the summary, skills and likely rounds. Uses an OpenAI-compatible model when configured, with a deterministic local extractor as fallback.
- **Resume library** — immutable per-application resume snapshots, private documents and labeled links.
- **Offers, archive & trash** — offer tracking with expiry, restorable archive, 30-day trash, and full account data export.
- **Auth** — email + password, optional Google OAuth and password-reset email.

## Tech stack

- **Next.js 16** (App Router) · **React 19** · **TypeScript** (strict)
- **Tailwind CSS v4** design system (dark-first, lime accent, responsive with mobile navigation)
- **SQLite** via `better-sqlite3` — WAL mode, foreign keys, FTS5 search; no external database
- **Zod** validation · opaque hashed session cookies · scrypt password hashing
- **Vitest** (service + security tests) · **Playwright** (desktop + mobile E2E)
- **Docker** multi-stage build, non-root runtime, health check, persistent `/app/data` volume

## Architecture

A modular monolith: HTTP route handlers stay thin — validation and authentication only — and typed service modules are the single path to the database.

```
Browser (React views)
   │  same-origin fetch · HttpOnly session cookie
   ▼
Next.js route handlers (app/api/**)     Zod validation · auth · ownership · rate limits
   ▼
Services (lib/services/**)              applications · rounds & events · documents · jd ·
   ▼                                    notifications · users · dashboard
SQLite (better-sqlite3) + private upload directory
```

- **Ownership-safe by design** — every service call is scoped to the authenticated user; cross-user access returns 404/403.
- **Serverless-friendly reminders** — materialised lazily on read with dedupe keys, plus an optional secured cron endpoint.
- **Timezone-aware** — stored in UTC, rendered in the user’s timezone with DST handling.
- **Private uploads** — streamed size limits, opaque storage keys, served only through an ownership-checked route.

## Testing

```bash
npm run typecheck       # strict TypeScript
npm test                # Vitest: service tests + security regression tests
npm run test:e2e        # Playwright: desktop + Pixel 7 mobile journeys
```

The end-to-end suite runs against its own temporary production server and database (port 3100), never the development database.

## Run locally

Requires Node.js 20.9+ (tested on Node 24).

```bash
npm install
cp .env.example .env.local   # optional
npm run seed                 # demo workspace + demo account
npm run dev                  # http://localhost:3000
```

Demo sign-in: `demo@karo.local` / `DemoKaro!2026` (local seed only — never run `seed` against a production database).

Production build: `npm run build && npm run start`. The `Dockerfile` produces a slim non-root image with a health check; see [`PROJECT_STATUS.md`](PROJECT_STATUS.md) for the verification and deployment record.

## Project structure

```
src/
  app/            pages (auth, onboarding, app) + API route handlers
  components/     views, workspace panels, auth forms, design-system UI
  lib/
    db.ts         schema + migrations
    services/     applications, events, documents, jd, notifications, users, dashboard
    session.ts, storage.ts, reminders.ts, time.ts
tests/            service, security and Playwright E2E tests
scripts/          demo seed, isolated E2E server, online backup
```
