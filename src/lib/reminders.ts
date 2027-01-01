import type { DB } from "./db";
import { newId, nowIso, parseJson, type AppRow } from "./core";

export interface EventReminderRow {
  id: string;
  user_id: string;
  application_id: string;
  round_id: string | null;
  starts_at: string;
  status: string;
  reminder_offsets: string;
}

export interface OfferReminderRow {
  id: string;
  user_id: string;
  application_id: string;
  acceptance_deadline: string | null;
  offer_status: string;
}

const DEADLINE_OFFSETS = [1440, 60];

function cancelPending(db: DB, where: string, params: unknown[], at: string) {
  db.prepare(
    `UPDATE reminders SET status = 'cancelled', cancelled_at = ? WHERE status = 'pending' AND ${where}`,
  ).run(at, ...params);
}

export function cancelEventReminders(db: DB, eventId: string, at: string = nowIso()) {
  cancelPending(db, "event_id = ?", [eventId], at);
}

export function cancelApplicationReminders(db: DB, applicationId: string, at: string = nowIso()) {
  cancelPending(db, "application_id = ?", [applicationId], at);
}

export function cancelOfferReminders(db: DB, applicationId: string, at: string = nowIso()) {
  cancelPending(db, "kind = 'offer_deadline' AND application_id = ?", [applicationId], at);
}

/** Replaces pending reminders for one scheduled event. Idempotent. */
export function syncEventReminders(db: DB, event: EventReminderRow, app: AppRow, now: Date = new Date()) {
  const at = now.toISOString();
  cancelEventReminders(db, event.id, at);
  if (event.status !== "scheduled" || app.deleted_at || app.archived_at) return;
  if (new Date(event.starts_at).getTime() <= now.getTime()) return;

  const offsets = parseJson<number[]>(event.reminder_offsets, []);
  const insert = db.prepare(
    `INSERT OR IGNORE INTO reminders
     (id, user_id, event_id, application_id, offer_id, kind, offset_minutes, scheduled_for, status, dedupe_key, created_at)
     VALUES (?, ?, ?, ?, NULL, 'event', ?, ?, 'pending', ?, ?)`,
  );
  for (const offset of offsets) {
    if (!Number.isFinite(offset) || offset < 0) continue;
    const scheduledFor = new Date(new Date(event.starts_at).getTime() - offset * 60_000);
    // Never queue reminders whose moment already passed (for example, adding an event two hours before with a 1-day reminder).
    if (scheduledFor.getTime() <= now.getTime()) continue;
    insert.run(
      newId(),
      event.user_id,
      event.id,
      event.application_id,
      offset,
      scheduledFor.toISOString(),
      newId(),
      at,
    );
  }
}

function deadlineRemindersApply(app: AppRow): boolean {
  if (app.deleted_at || app.archived_at) return false;
  return !["Rejected", "Withdrawn", "Cancelled"].includes(app.status);
}

/** Replaces pending deadline reminders for an application. */
export function syncDeadlineReminders(db: DB, app: AppRow, now: Date = new Date()) {
  const at = now.toISOString();
  cancelPending(db, "kind = 'deadline' AND application_id = ?", [app.id], at);
  if (app.deadline_type !== "known" || !app.deadline || !deadlineRemindersApply(app)) return;
  const startsAt = new Date(app.deadline).getTime();
  if (startsAt <= now.getTime()) return;

  const insert = db.prepare(
    `INSERT OR IGNORE INTO reminders
     (id, user_id, event_id, application_id, offer_id, kind, offset_minutes, scheduled_for, status, dedupe_key, created_at)
     VALUES (?, ?, NULL, ?, NULL, 'deadline', ?, ?, 'pending', ?, ?)`,
  );
  for (const offset of DEADLINE_OFFSETS) {
    const scheduledFor = new Date(startsAt - offset * 60_000);
    if (scheduledFor.getTime() <= now.getTime()) continue;
    insert.run(
      newId(),
      app.user_id,
      app.id,
      offset,
      scheduledFor.toISOString(),
      newId(),
      at,
    );
  }
}

function offerIsPending(offer: OfferReminderRow): boolean {
  return offer.offer_status === "Pending";
}

/** Replaces pending offer acceptance-deadline reminders. */
export function syncOfferDeadlineReminders(db: DB, offer: OfferReminderRow, app: AppRow, now: Date = new Date()) {
  const at = now.toISOString();
  cancelOfferReminders(db, offer.application_id, at);
  if (!offerIsPending(offer) || !offer.acceptance_deadline || app.deleted_at || app.archived_at) return;
  const startsAt = new Date(offer.acceptance_deadline).getTime();
  if (startsAt <= now.getTime()) return;

  const insert = db.prepare(
    `INSERT OR IGNORE INTO reminders
     (id, user_id, event_id, application_id, offer_id, kind, offset_minutes, scheduled_for, status, dedupe_key, created_at)
     VALUES (?, ?, NULL, ?, ?, 'offer_deadline', ?, ?, 'pending', ?, ?)`,
  );
  for (const offset of DEADLINE_OFFSETS) {
    const scheduledFor = new Date(startsAt - offset * 60_000);
    if (scheduledFor.getTime() <= now.getTime()) continue;
    insert.run(
      newId(),
      offer.user_id,
      offer.application_id,
      offer.id,
      offset,
      scheduledFor.toISOString(),
      newId(),
      at,
    );
  }
}

/** Rebuilds all pending reminders for an application after restore/unarchive. */
export function resyncApplicationReminders(db: DB, applicationId: string, now: Date = new Date()) {
  const app = db.prepare("SELECT * FROM applications WHERE id = ?").get(applicationId) as AppRow | undefined;
  const at = now.toISOString();
  if (!app || app.deleted_at || app.archived_at) {
    cancelApplicationReminders(db, applicationId, at);
    return;
  }
  syncDeadlineReminders(db, app, now);
  const events = db
    .prepare("SELECT id, user_id, application_id, round_id, starts_at, status, reminder_offsets FROM events WHERE application_id = ?")
    .all(applicationId) as EventReminderRow[];
  for (const event of events) syncEventReminders(db, event, app, now);
  const offer = db
    .prepare("SELECT id, user_id, application_id, acceptance_deadline, offer_status FROM offers WHERE application_id = ?")
    .get(applicationId) as OfferReminderRow | undefined;
  if (offer) syncOfferDeadlineReminders(db, offer, app, now);
  else cancelOfferReminders(db, applicationId, at);
}
