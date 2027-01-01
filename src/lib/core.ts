import { randomBytes, randomUUID } from "node:crypto";
import type { DB } from "./db";
import { NOTIFICATION_TYPES, type NotificationType, type Priority } from "./constants";
import { notFound } from "./errors";
import { formatInTz, safeTimezone } from "./time";

export function newId(): string {
  return randomUUID();
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function nowIso(date: Date = new Date()): string {
  return date.toISOString();
}

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function toBool(value: unknown): boolean {
  return value === 1 || value === true;
}

export interface AppRow {
  id: string;
  user_id: string;
  company_name: string;
  role: string;
  application_type: "Internship" | "Placement / Full-time";
  job_description_url: string | null;
  deadline: string | null;
  deadline_type: "known" | "none" | "unknown";
  salary: string | null;
  location: string | null;
  work_mode: string;
  date_applied: string | null;
  resume_id: string | null;
  resume_snapshot: string | null;
  referral: string | null;
  contact_person: string | null;
  contact_email: string | null;
  notes: string;
  priority: Priority;
  source_type: "On-campus" | "Off-campus";
  source_detail: string | null;
  status: string;
  previous_status: string | null;
  archived_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  last_activity_at: string;
}

export function getOwnedApplication(
  db: DB,
  userId: string,
  applicationId: string,
  options: { includeDeleted?: boolean; includeArchived?: boolean } = {},
): AppRow {
  const row = db.prepare("SELECT * FROM applications WHERE id = ? AND user_id = ?").get(applicationId, userId) as AppRow | undefined;
  if (!row) throw notFound("Application not found.");
  if (!options.includeDeleted && row.deleted_at) throw notFound("Application not found.");
  if (options.includeArchived === false && row.archived_at) throw notFound("Application is archived.");
  return row;
}

export function requireActiveApplication(db: DB, userId: string, applicationId: string): AppRow {
  const row = db.prepare("SELECT * FROM applications WHERE id = ? AND user_id = ?").get(applicationId, userId) as AppRow | undefined;
  if (!row || row.deleted_at) throw notFound("Application not found.");
  return row;
}

export function touchApplication(db: DB, applicationId: string, at: string = nowIso()) {
  db.prepare("UPDATE applications SET last_activity_at = ?, updated_at = ? WHERE id = ?").run(at, at, applicationId);
}

export interface ActivityInput {
  userId: string;
  applicationId?: string | null;
  roundId?: string | null;
  eventId?: string | null;
  type: string;
  message: string;
  metadata?: Record<string, unknown> | null;
  createdAt?: string;
  coalesceWithinMs?: number;
}

export function logActivity(db: DB, input: ActivityInput): string {
  const at = input.createdAt ?? nowIso();
  if (input.coalesceWithinMs && input.applicationId) {
    const latest = db
      .prepare(
        "SELECT id, created_at FROM activities WHERE user_id = ? AND application_id = ? AND type = ? ORDER BY created_at DESC LIMIT 1",
      )
      .get(input.userId, input.applicationId, input.type) as { id: string; created_at: string } | undefined;
    if (latest && new Date(at).getTime() - new Date(latest.created_at).getTime() <= input.coalesceWithinMs) {
      db.prepare("UPDATE activities SET message = ?, metadata = ?, created_at = ? WHERE id = ?").run(
        input.message,
        input.metadata ? JSON.stringify(input.metadata) : null,
        at,
        latest.id,
      );
      return latest.id;
    }
  }
  const id = newId();
  db.prepare(
    `INSERT INTO activities (id, user_id, application_id, round_id, event_id, type, message, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.userId,
    input.applicationId ?? null,
    input.roundId ?? null,
    input.eventId ?? null,
    input.type,
    input.message,
    input.metadata ? JSON.stringify(input.metadata) : null,
    at,
  );
  return id;
}

export interface PrefValue {
  inApp: boolean;
  browser: boolean;
}

export function getEffectivePrefs(db: DB, userId: string): Record<NotificationType, PrefValue> {
  const rows = db.prepare("SELECT type, in_app, browser FROM notification_preferences WHERE user_id = ?").all(userId) as Array<{
    type: string;
    in_app: number;
    browser: number;
  }>;
  const map = {} as Record<NotificationType, PrefValue>;
  for (const meta of NOTIFICATION_TYPES) {
    map[meta.type] = { inApp: meta.defaultInApp, browser: meta.defaultBrowser };
  }
  for (const row of rows) {
    if (row.type in map) {
      map[row.type as NotificationType] = { inApp: toBool(row.in_app), browser: toBool(row.browser) };
    }
  }
  return map;
}

export function ensureNotificationPreferences(db: DB, userId: string, at: string = nowIso()) {
  const insert = db.prepare(
    "INSERT OR IGNORE INTO notification_preferences (user_id, type, in_app, browser) VALUES (?, ?, ?, ?)",
  );
  for (const meta of NOTIFICATION_TYPES) {
    insert.run(userId, meta.type, meta.defaultInApp ? 1 : 0, meta.defaultBrowser ? 1 : 0);
  }
}

export interface EmitNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  applicationId?: string | null;
  eventId?: string | null;
  roundId?: string | null;
  actionUrl?: string | null;
  dedupeKey: string;
  createdAt?: string;
  /** Force-deliver in-app for user-triggered confirmations regardless of preferences. */
  ignorePreferences?: boolean;
}

/**
 * Creates an in-app/browser notification respecting the user's channel choices.
 * Returns true when a new row was created.
 */
export function emitNotification(db: DB, input: EmitNotificationInput): boolean {
  let inApp = true;
  let browser = true;
  if (!input.ignorePreferences) {
    const prefs = getEffectivePrefs(db, input.userId);
    const pref = prefs[input.type] ?? { inApp: true, browser: true };
    inApp = pref.inApp;
    browser = pref.browser;
    if (!inApp && !browser) return false;
  }
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO notifications
       (id, user_id, application_id, event_id, round_id, type, title, body, action_url, deliver_in_app, deliver_browser, read_at, dedupe_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    )
    .run(
      newId(),
      input.userId,
      input.applicationId ?? null,
      input.eventId ?? null,
      input.roundId ?? null,
      input.type,
      input.title,
      input.body,
      input.actionUrl ?? null,
      inApp ? 1 : 0,
      browser ? 1 : 0,
      input.dedupeKey,
      input.createdAt ?? nowIso(),
    );
  return result.changes > 0;
}

export function rebuildApplicationFts(db: DB, applicationId: string) {
  db.prepare("DELETE FROM applications_fts WHERE application_id = ?").run(applicationId);
  const app = db.prepare("SELECT * FROM applications WHERE id = ?").get(applicationId) as AppRow | undefined;
  if (!app) return;
  const jd = db.prepare("SELECT original_text, summary_json FROM job_descriptions WHERE application_id = ?").get(applicationId) as
    | { original_text: string | null; summary_json: string | null }
    | undefined;
  const rounds = db
    .prepare("SELECT name, type, custom_type, notes FROM rounds WHERE application_id = ? ORDER BY position")
    .all(applicationId) as Array<{ name: string; type: string; custom_type: string | null; notes: string }>;
  const roundText = rounds
    .map((r) => `${r.name} ${r.type} ${r.custom_type ?? ""} ${r.notes}`)
    .join(" ")
    .slice(0, 20_000);
  let jdText = "";
  if (jd) {
    const summary = parseJson<Record<string, unknown>>(jd.summary_json, {});
    jdText = [
      jd.original_text ?? "",
      ...Object.values(summary).flatMap((v) => (Array.isArray(v) ? v : typeof v === "string" ? [v] : [])),
    ]
      .join(" ")
      .slice(0, 80_000);
  }
  db.prepare(
    `INSERT INTO applications_fts
     (application_id, company_name, role, status, location, source, notes, contact_person, jd_text, rounds_text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    app.id,
    app.company_name,
    app.role,
    app.status,
    app.location ?? "",
    `${app.source_type} ${app.source_detail ?? ""}`,
    app.notes.slice(0, 40_000),
    `${app.contact_person ?? ""} ${app.contact_email ?? ""}`,
    jdText,
    roundText,
  );
}

export function formatDateTimeHuman(iso: string, tz: string): string {
  const zone = safeTimezone(tz);
  return formatInTz(iso, zone, "EEE, d MMM · h:mm a");
}

export function formatDateHuman(iso: string, tz: string): string {
  const zone = safeTimezone(tz);
  return formatInTz(iso, zone, "d MMM yyyy");
}

export function formatTimeHuman(iso: string, tz: string): string {
  const zone = safeTimezone(tz);
  return formatInTz(iso, zone, "h:mm a");
}

export function clampString(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}
