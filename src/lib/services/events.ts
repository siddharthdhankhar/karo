import type { DB } from "../db";
import { getDb } from "../db";
import { badRequest, conflict, notFound, unprocessable } from "../errors";
import { formatDateTimeHuman } from "../core";
import { newId, nowIso, parseJson, type AppRow } from "../core";
import { rebuildApplicationFts, logActivity, touchApplication, emitNotification, requireActiveApplication } from "../core";
import { EVENT_TYPES, ROUND_TYPES, type EventStatus, type EventType, type RoundStatus, type RoundType } from "../constants";
import { eventNotificationType, isInterviewEventType, roundTypeToEventType } from "../constants";
import { cancelEventReminders, syncEventReminders, type EventReminderRow } from "../reminders";
import { normalizeHttpUrl } from "../url";
import { formatInTz, localDateKey, safeTimezone } from "../time";
import type { EventItem, RoundEventItem, RoundItem } from "../types";

export interface EventRow {
  id: string;
  user_id: string;
  application_id: string;
  round_id: string | null;
  type: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  duration_minutes: number | null;
  all_day: number;
  location: string | null;
  meeting_link: string | null;
  notes: string;
  status: EventStatus;
  reminder_offsets: string;
  original_starts_at: string | null;
  rescheduled_count: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RoundRow {
  id: string;
  application_id: string;
  user_id: string;
  name: string;
  type: string;
  custom_type: string | null;
  position: number;
  status: RoundStatus;
  notes: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export function userTimezone(db: DB, userId: string): string {
  const row = db.prepare("SELECT timezone FROM users WHERE id = ?").get(userId) as { timezone: string } | undefined;
  return safeTimezone(row?.timezone);
}

export function assertEditable(app: AppRow) {
  if (app.deleted_at) throw notFound("Application not found.");
  if (app.archived_at) {
    throw conflict("This application is archived. Restore it from Archive to make changes.", { code: "ARCHIVED" });
  }
}

export function parseIsoDate(value: string, label = "Date and time"): string {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) throw unprocessable(`${label} is not a valid date and time.`);
  return date.toISOString();
}

export function normalizeReminderOffsets(value: unknown): number[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw unprocessable("Reminder settings are invalid.");
  const unique = new Set<number>();
  for (const item of value) {
    const n = Number(item);
    if (!Number.isInteger(n) || n < 0 || n > 20_160) throw unprocessable("Reminder offsets must be between 0 minutes and 14 days.");
    unique.add(n);
  }
  return [...unique].sort((a, b) => b - a);
}

function cleanText(value: string | null | undefined, max: number, label: string): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) throw unprocessable(`${label} must be ${max} characters or fewer.`);
  return trimmed;
}

function cleanLink(value: string | null | undefined): string | null {
  if (value === null || value === undefined || !value.trim()) return null;
  try {
    return normalizeHttpUrl(value);
  } catch (error) {
    throw unprocessable(error instanceof Error ? error.message : "Enter a valid meeting link.");
  }
}

function resolveCreateTimes(input: { startsAt: string; endsAt?: string | null; durationMinutes?: number | null }) {
  const startsAt = parseIsoDate(input.startsAt, "Start time");
  const startMs = new Date(startsAt).getTime();
  let endsAt: string | null = null;
  let durationMinutes: number | null = null;
  if (input.endsAt) {
    endsAt = parseIsoDate(input.endsAt, "End time");
    if (new Date(endsAt).getTime() <= startMs) throw unprocessable("End time must be after the start time.");
    durationMinutes = Math.round((new Date(endsAt).getTime() - startMs) / 60_000);
  } else if (input.durationMinutes !== undefined && input.durationMinutes !== null) {
    if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 1 || input.durationMinutes > 10_080) {
      throw unprocessable("Duration must be between 1 minute and 7 days.");
    }
    durationMinutes = input.durationMinutes;
    endsAt = new Date(startMs + durationMinutes * 60_000).toISOString();
  }
  return { startsAt, endsAt, durationMinutes };
}

function resolveUpdateTimes(
  old: EventRow,
  patch: { startsAt?: string; endsAt?: string | null; durationMinutes?: number | null },
) {
  const startsAt = patch.startsAt !== undefined ? parseIsoDate(patch.startsAt, "Start time") : old.starts_at;
  const startMs = new Date(startsAt).getTime();
  const startChanged = startMs !== new Date(old.starts_at).getTime();

  let endsAt: string | null = old.ends_at;
  let durationMinutes: number | null = old.duration_minutes;

  if (patch.endsAt !== undefined) {
    if (patch.endsAt === null || patch.endsAt === "") {
      if (patch.durationMinutes === undefined || patch.durationMinutes === null) {
        endsAt = null;
        durationMinutes = null;
      }
    } else {
      endsAt = parseIsoDate(patch.endsAt, "End time");
      if (new Date(endsAt).getTime() <= startMs) throw unprocessable("End time must be after the start time.");
      durationMinutes = Math.round((new Date(endsAt).getTime() - startMs) / 60_000);
    }
  }
  if (patch.durationMinutes !== undefined) {
    if (patch.durationMinutes === null) {
      if (patch.endsAt === undefined) {
        endsAt = null;
        durationMinutes = null;
      }
    } else {
      if (!Number.isInteger(patch.durationMinutes) || patch.durationMinutes < 1 || patch.durationMinutes > 10_080) {
        throw unprocessable("Duration must be between 1 minute and 7 days.");
      }
      durationMinutes = patch.durationMinutes;
      endsAt = new Date(startMs + durationMinutes * 60_000).toISOString();
    }
  }
  if (startChanged && patch.endsAt === undefined && patch.durationMinutes === undefined) {
    if (old.duration_minutes !== null) {
      durationMinutes = old.duration_minutes;
      endsAt = new Date(startMs + durationMinutes * 60_000).toISOString();
    } else if (old.ends_at) {
      const oldDuration = Math.max(1, Math.round((new Date(old.ends_at).getTime() - new Date(old.starts_at).getTime()) / 60_000));
      durationMinutes = oldDuration;
      endsAt = new Date(startMs + oldDuration * 60_000).toISOString();
    }
  }
  if (endsAt && new Date(endsAt).getTime() <= startMs) throw unprocessable("End time must be after the start time.");
  return { startsAt, endsAt, durationMinutes, startChanged };
}

function mapRoundEvent(row: EventRow): RoundEventItem {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    durationMinutes: row.duration_minutes,
    location: row.location,
    meetingLink: row.meeting_link,
    notes: row.notes,
    status: row.status,
    reminderOffsets: parseJson<number[]>(row.reminder_offsets, []),
    originalStartsAt: row.original_starts_at,
    rescheduledCount: row.rescheduled_count,
    completedAt: row.completed_at,
  };
}

function getRoundEvent(db: DB, roundId: string): EventRow | undefined {
  return db
    .prepare(
      `SELECT * FROM events WHERE round_id = ?
       ORDER BY CASE status WHEN 'scheduled' THEN 0 ELSE 1 END, starts_at DESC, created_at DESC LIMIT 1`,
    )
    .get(roundId) as EventRow | undefined;
}

export function mapRound(row: RoundRow, eventRow: EventRow | undefined, app: AppRow): RoundItem {
  return {
    id: row.id,
    applicationId: row.application_id,
    name: row.name,
    type: row.type,
    customType: row.custom_type,
    position: row.position,
    status: row.status,
    notes: row.notes,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    event: eventRow ? mapRoundEvent(eventRow) : null,
  };
}

function withAppInfo(row: EventRow, app: AppRow, roundName: string | null): EventItem {
  return {
    ...mapRoundEvent(row),
    source: "event",
    applicationId: row.application_id,
    companyName: app.company_name,
    role: app.role,
    roundId: row.round_id,
    roundName,
    allDay: Boolean(row.all_day),
    createdAt: row.created_at,
  };
}

export function getApplicationEvents(db: DB, app: AppRow): EventItem[] {
  const rows = db.prepare("SELECT * FROM events WHERE application_id = ? ORDER BY starts_at ASC").all(app.id) as EventRow[];
  const rounds = new Map(
    (db.prepare("SELECT id, name FROM rounds WHERE application_id = ?").all(app.id) as Array<{ id: string; name: string }>).map((r) => [r.id, r.name]),
  );
  return rows.map((row) => withAppInfo(row, app, row.round_id ? rounds.get(row.round_id) ?? null : null));
}

export function getApplicationRounds(db: DB, app: AppRow): RoundItem[] {
  const rows = db.prepare("SELECT * FROM rounds WHERE application_id = ? ORDER BY position ASC, created_at ASC").all(app.id) as RoundRow[];
  return rows.map((row) => mapRound(row, getRoundEvent(db, row.id), app));
}

export function getEventOwned(db: DB, userId: string, eventId: string): { event: EventRow; app: AppRow } {
  const event = db.prepare("SELECT * FROM events WHERE id = ? AND user_id = ?").get(eventId, userId) as EventRow | undefined;
  if (!event) throw notFound("Event not found.");
  const app = db.prepare("SELECT * FROM applications WHERE id = ? AND user_id = ?").get(event.application_id, userId) as AppRow | undefined;
  if (!app) throw notFound("Event not found.");
  return { event, app };
}

function getRoundOwned(db: DB, userId: string, roundId: string): { round: RoundRow; app: AppRow } {
  const round = db.prepare("SELECT * FROM rounds WHERE id = ? AND user_id = ?").get(roundId, userId) as RoundRow | undefined;
  if (!round) throw notFound("Round not found.");
  const app = db.prepare("SELECT * FROM applications WHERE id = ? AND user_id = ?").get(round.application_id, userId) as AppRow | undefined;
  if (!app) throw notFound("Round not found.");
  return { round, app };
}

export interface EventCreateInput {
  applicationId: string;
  roundId?: string | null;
  type: string;
  title: string;
  startsAt: string;
  endsAt?: string | null;
  durationMinutes?: number | null;
  allDay?: boolean;
  location?: string | null;
  meetingLink?: string | null;
  notes?: string | null;
  reminderOffsets?: number[];
  status?: EventStatus;
}

export const MANUAL_EVENT_TYPES: string[] = EVENT_TYPES.filter((type) => type !== "Deadline" && type !== "Offer deadline");

export function createEvent(userId: string, input: EventCreateInput, now: Date = new Date(), db: DB = getDb()): EventItem {
  const app = requireActiveApplication(db, userId, input.applicationId);
  assertEditable(app);
  const type = input.type;
  if (!MANUAL_EVENT_TYPES.includes(type)) throw unprocessable("Choose a valid event type.");
  const title = cleanText(input.title, 160, "Event title");
  if (!title) throw unprocessable("Give this event a name.");
  const times = resolveCreateTimes(input);
  const location = cleanText(input.location ?? null, 200, "Location");
  const meetingLink = cleanLink(input.meetingLink ?? null);
  const notes = cleanText(input.notes ?? null, 5000, "Notes") ?? "";
  const reminderOffsets = normalizeReminderOffsets(input.reminderOffsets ?? [1440, 60]);
  const allDay = input.allDay ? 1 : 0;

  let roundId: string | null = null;
  let roundName: string | null = null;
  if (input.roundId) {
    const round = db.prepare("SELECT * FROM rounds WHERE id = ? AND application_id = ? AND user_id = ?").get(input.roundId, app.id, userId) as RoundRow | undefined;
    if (!round) throw unprocessable("The selected round does not belong to this application.");
    roundId = round.id;
    roundName = round.name;
  }

  const at = now.toISOString();
  const id = newId();
  const run = db.transaction(() => {
    db.prepare(
      `INSERT INTO events
       (id, user_id, application_id, round_id, type, title, starts_at, ends_at, duration_minutes, all_day, location, meeting_link, notes, status, reminder_offsets, original_starts_at, rescheduled_count, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, NULL, 0, NULL, ?, ?)`,
    ).run(
      id,
      userId,
      app.id,
      roundId,
      type,
      title,
      times.startsAt,
      times.endsAt,
      times.durationMinutes,
      allDay,
      location,
      meetingLink,
      notes,
      JSON.stringify(reminderOffsets),
      at,
      at,
    );
    if (roundId) {
      db.prepare("UPDATE rounds SET status = 'scheduled', completed_at = NULL, updated_at = ? WHERE id = ?").run(at, roundId);
    }
    const event: EventReminderRow = {
      id,
      user_id: userId,
      application_id: app.id,
      round_id: roundId,
      starts_at: times.startsAt,
      status: "scheduled",
      reminder_offsets: JSON.stringify(reminderOffsets),
    };
    syncEventReminders(db, event, app, now);
    touchApplication(db, app.id, at);
    const tz = userTimezone(db, userId);
    const friendly = formatDateTimeHuman(times.startsAt, tz);
    logActivity(db, {
      userId,
      applicationId: app.id,
      roundId,
      eventId: id,
      type: "event_scheduled",
      message: `${title} scheduled for ${friendly}`,
      metadata: { startsAt: times.startsAt, type },
      createdAt: at,
    });
    emitNotification(db, {
      userId,
      type: eventNotificationType(type, false),
      title: isInterviewEventType(type) ? `Interview scheduled · ${app.company_name}` : `${type} scheduled · ${app.company_name}`,
      body: `${title} (${app.role})\n${friendly}`,
      applicationId: app.id,
      eventId: id,
      roundId,
      actionUrl: `/applications/${app.id}?tab=timeline`,
      dedupeKey: `event-scheduled:${id}`,
      createdAt: at,
    });
  });
  run();
  const row = db.prepare("SELECT * FROM events WHERE id = ?").get(id) as EventRow;
  return withAppInfo(row, app, roundName);
}

export interface EventUpdateInput {
  type?: string;
  title?: string;
  startsAt?: string;
  endsAt?: string | null;
  durationMinutes?: number | null;
  allDay?: boolean;
  location?: string | null;
  meetingLink?: string | null;
  notes?: string | null;
  reminderOffsets?: number[];
  status?: EventStatus;
}

export function updateEvent(
  userId: string,
  eventId: string,
  patch: EventUpdateInput,
  now: Date = new Date(),
  db: DB = getDb(),
  options: { skipActivity?: boolean; skipRescheduleNotice?: boolean } = {},
): EventItem {
  const { event: old, app } = getEventOwned(db, userId, eventId);
  assertEditable(app);
  const at = now.toISOString();
  const tz = userTimezone(db, userId);

  const nextType = patch.type !== undefined ? patch.type : old.type;
  if (!MANUAL_EVENT_TYPES.includes(nextType)) throw unprocessable("Choose a valid event type.");
  const nextTitle = patch.title !== undefined ? cleanText(patch.title, 160, "Event title") : old.title;
  if (!nextTitle) throw unprocessable("Give this event a name.");
  const times = resolveUpdateTimes(old, patch);
  const nextLocation = patch.location !== undefined ? cleanText(patch.location, 200, "Location") : old.location;
  const nextLink = patch.meetingLink !== undefined ? cleanLink(patch.meetingLink) : old.meeting_link;
  const nextNotes = patch.notes !== undefined ? cleanText(patch.notes, 5000, "Notes") ?? "" : old.notes;
  const nextOffsets = patch.reminderOffsets !== undefined ? normalizeReminderOffsets(patch.reminderOffsets) : parseJson<number[]>(old.reminder_offsets, []);
  const nextStatus = patch.status !== undefined ? patch.status : old.status;
  if (!["scheduled", "completed", "missed", "cancelled"].includes(nextStatus)) throw unprocessable("Choose a valid event status.");
  const nextAllDay = patch.allDay !== undefined ? (patch.allDay ? 1 : 0) : old.all_day;

  const statusChanged = nextStatus !== old.status;
  const startsChanged = times.startChanged;
  const detailsChanged =
    nextType !== old.type ||
    nextTitle !== old.title ||
    nextLocation !== old.location ||
    nextLink !== old.meeting_link ||
    nextNotes !== old.notes ||
    JSON.stringify(nextOffsets) !== JSON.stringify(parseJson<number[]>(old.reminder_offsets, [])) ||
    nextAllDay !== old.all_day;
  const endChanged = times.endsAt !== old.ends_at || times.durationMinutes !== old.duration_minutes;

  if (!statusChanged && !startsChanged && !detailsChanged && !endChanged) {
    return withAppInfo(old, app, old.round_id ? (db.prepare("SELECT name FROM rounds WHERE id = ?").get(old.round_id) as { name: string } | undefined)?.name ?? null : null);
  }

  const run = db.transaction(() => {
    db.prepare(
      `UPDATE events SET type = ?, title = ?, starts_at = ?, ends_at = ?, duration_minutes = ?, all_day = ?, location = ?, meeting_link = ?, notes = ?, status = ?, reminder_offsets = ?,
       original_starts_at = ?, rescheduled_count = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
    ).run(
      nextType,
      nextTitle,
      times.startsAt,
      times.endsAt,
      times.durationMinutes,
      nextAllDay,
      nextLocation,
      nextLink,
      nextNotes,
      nextStatus,
      JSON.stringify(nextOffsets),
      startsChanged ? old.original_starts_at ?? old.starts_at : old.original_starts_at,
      startsChanged ? old.rescheduled_count + 1 : old.rescheduled_count,
      nextStatus === "completed" ? (old.status === "completed" ? old.completed_at : at) : null,
      at,
      eventId,
    );

    const updatedRow: EventReminderRow = {
      id: eventId,
      user_id: old.user_id,
      application_id: old.application_id,
      round_id: old.round_id,
      starts_at: times.startsAt,
      status: nextStatus,
      reminder_offsets: JSON.stringify(nextOffsets),
    };

    if (old.round_id) {
      if (nextStatus === "completed") {
        db.prepare("UPDATE rounds SET status = 'completed', completed_at = COALESCE(completed_at, ?), updated_at = ? WHERE id = ?").run(at, at, old.round_id);
      } else if (nextStatus === "missed") {
        db.prepare("UPDATE rounds SET status = 'missed', updated_at = ? WHERE id = ?").run(at, old.round_id);
      } else if (nextStatus === "cancelled") {
        db.prepare("UPDATE rounds SET status = 'cancelled', updated_at = ? WHERE id = ?").run(at, old.round_id);
      } else if (old.status !== "scheduled" && nextStatus === "scheduled") {
        db.prepare("UPDATE rounds SET status = 'scheduled', completed_at = NULL, updated_at = ? WHERE id = ?").run(at, old.round_id);
      }
    }

    // Rescheduling/reopening replaces all pending reminders for this event; nothing is duplicated.
    syncEventReminders(db, updatedRow, app, now);
    touchApplication(db, app.id, at);

    if (!options.skipActivity) {
      if (startsChanged) {
        const from = formatDateTimeHuman(old.starts_at, tz);
        const to = formatDateTimeHuman(times.startsAt, tz);
        logActivity(db, {
          userId,
          applicationId: app.id,
          roundId: old.round_id,
          eventId,
          type: "event_rescheduled",
          message: `${nextTitle} rescheduled from ${from} to ${to}`,
          metadata: { from: old.starts_at, to: times.startsAt },
          createdAt: at,
        });
        if (!options.skipRescheduleNotice) {
          emitNotification(db, {
            userId,
            type: "schedule_change",
            title: `Schedule changed · ${app.company_name}`,
            body: `${nextTitle} moved from ${from} to ${to}.`,
            applicationId: app.id,
            eventId,
            roundId: old.round_id,
            actionUrl: `/applications/${app.id}?tab=timeline`,
            dedupeKey: `event-rescheduled:${eventId}:${at}:${Math.random().toString(36).slice(2, 8)}`,
            createdAt: at,
          });
        }
      } else if (endChanged) {
        logActivity(db, {
          userId,
          applicationId: app.id,
          roundId: old.round_id,
          eventId,
          type: "event_updated",
          message: `${nextTitle} timing updated`,
          createdAt: at,
        });
      }

      if (statusChanged) {
        const label =
          nextStatus === "completed"
            ? "marked completed"
            : nextStatus === "missed"
              ? "marked missed"
              : nextStatus === "cancelled"
                ? "cancelled"
                : "reopened";
        logActivity(db, {
          userId,
          applicationId: app.id,
          roundId: old.round_id,
          eventId,
          type: `event_${nextStatus}`,
          message: `${nextTitle} ${label}`,
          metadata: { from: old.status, to: nextStatus },
          createdAt: new Date(new Date(at).getTime() + 1).toISOString(),
        });
        if (nextStatus === "cancelled" || (old.status === "cancelled" && nextStatus === "scheduled")) {
          emitNotification(db, {
            userId,
            type: "schedule_change",
            title: nextStatus === "cancelled" ? `Event cancelled · ${app.company_name}` : `Event restored · ${app.company_name}`,
            body: `${nextTitle} (${app.role}) was ${nextStatus === "cancelled" ? "cancelled" : "put back on your calendar"}.`,
            applicationId: app.id,
            eventId,
            roundId: old.round_id,
            actionUrl: `/applications/${app.id}?tab=timeline`,
            dedupeKey: `event-status:${eventId}:${at}:${Math.random().toString(36).slice(2, 8)}`,
            createdAt: at,
          });
        }
      }

      if (detailsChanged && !startsChanged) {
        logActivity(db, {
          userId,
          applicationId: app.id,
          roundId: old.round_id,
          eventId,
          type: "event_updated",
          message: `${nextTitle} details updated`,
          createdAt: at,
        });
      }
    }
    if (old.round_id) rebuildApplicationFts(db, app.id);
  });
  run();

  const row = db.prepare("SELECT * FROM events WHERE id = ?").get(eventId) as EventRow;
  const roundName = row.round_id ? (db.prepare("SELECT name FROM rounds WHERE id = ?").get(row.round_id) as { name: string } | undefined)?.name ?? null : null;
  return withAppInfo(row, app, roundName);
}

export function deleteEvent(userId: string, eventId: string, now: Date = new Date(), db: DB = getDb(), options: { silent?: boolean } = {}) {
  const { event, app } = getEventOwned(db, userId, eventId);
  assertEditable(app);
  const at = now.toISOString();
  const tz = userTimezone(db, userId);
  db.transaction(() => {
    cancelEventReminders(db, eventId, at);
    db.prepare("DELETE FROM events WHERE id = ?").run(eventId);
    if (event.round_id) {
      const round = db.prepare("SELECT * FROM rounds WHERE id = ?").get(event.round_id) as RoundRow | undefined;
      if (round && round.status !== "completed") {
        const remaining = db.prepare("SELECT COUNT(*) AS count FROM events WHERE round_id = ? AND status = 'scheduled'").get(round.id) as { count: number };
        if (!remaining.count) {
          db.prepare("UPDATE rounds SET status = 'pending', completed_at = NULL, updated_at = ? WHERE id = ?").run(at, round.id);
        }
      }
    }
    touchApplication(db, app.id, at);
    logActivity(db, {
      userId,
      applicationId: app.id,
      roundId: event.round_id,
      type: "event_deleted",
      message: `${event.title} (${formatDateTimeHuman(event.starts_at, tz)}) was removed from the calendar`,
      createdAt: at,
    });
    if (!options.silent && event.status === "scheduled") {
      emitNotification(db, {
        userId,
        type: "schedule_change",
        title: `Event removed · ${app.company_name}`,
        body: `${event.title} (${app.role}) was removed from your calendar.`,
        applicationId: app.id,
        roundId: event.round_id,
        actionUrl: `/applications/${app.id}?tab=timeline`,
        dedupeKey: `event-deleted:${eventId}:${at}`,
        createdAt: at,
      });
    }
    if (event.round_id) rebuildApplicationFts(db, app.id);
  })();
}

export interface ScheduleInput {
  startsAt: string;
  endsAt?: string | null;
  durationMinutes?: number | null;
  allDay?: boolean;
  location?: string | null;
  meetingLink?: string | null;
  notes?: string | null;
  reminderOffsets?: number[];
}

export interface RoundCreateInput {
  name: string;
  type: string;
  customType?: string | null;
  notes?: string | null;
  schedule?: ScheduleInput | null;
}

function cleanRoundFields(input: { name?: string; type?: string; customType?: string | null; notes?: string | null }) {
  const name = cleanText(input.name ?? null, 120, "Round name");
  if (!name) throw unprocessable("Give this round a name.");
  if (!input.type || !ROUND_TYPES.includes(input.type as RoundType)) throw unprocessable("Choose a valid round type.");
  const customType = input.type === "Other" ? cleanText(input.customType ?? null, 80, "Custom round type") : null;
  const notes = cleanText(input.notes ?? null, 5000, "Notes") ?? "";
  return { name, type: input.type, customType, notes };
}

function addRoundInternal(
  userId: string,
  app: AppRow,
  input: RoundCreateInput,
  now: Date,
  db: DB,
  afterRoundId?: string,
): RoundItem {
  assertEditable(app);
  const { name, type, customType, notes } = cleanRoundFields(input);
  const at = now.toISOString();
  const id = newId();
  let position: number;
  const existing = db.prepare("SELECT id, position FROM rounds WHERE application_id = ? ORDER BY position ASC").all(app.id) as Array<{ id: string; position: number }>;
  if (afterRoundId) {
    const idx = existing.findIndex((r) => r.id === afterRoundId);
    position = idx >= 0 ? idx + 1 : existing.length;
    const shift = db.prepare("UPDATE rounds SET position = position + 1 WHERE application_id = ? AND position >= ?");
    shift.run(app.id, position);
  } else {
    position = existing.length ? Math.max(...existing.map((r) => r.position)) + 1 : 0;
  }

  db.prepare(
    `INSERT INTO rounds (id, application_id, user_id, name, type, custom_type, position, status, notes, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?, ?)`,
  ).run(id, app.id, userId, name, type, customType, position, notes, at, at);
  touchApplication(db, app.id, at);
  logActivity(db, {
    userId,
    applicationId: app.id,
    roundId: id,
    type: "round_added",
    message: `Round added: ${name}`,
    metadata: { type },
    createdAt: at,
  });
  rebuildApplicationFts(db, app.id);

  if (input.schedule) {
    createEvent(
      userId,
      {
        applicationId: app.id,
        roundId: id,
        type: roundTypeToEventType(type),
        title: name,
        ...input.schedule,
      },
      now,
      db,
    );
  }
  const row = db.prepare("SELECT * FROM rounds WHERE id = ?").get(id) as RoundRow;
  return mapRound(row, getRoundEvent(db, id), app);
}

export function addRound(userId: string, applicationId: string, input: RoundCreateInput, now: Date = new Date(), db: DB = getDb()): RoundItem {
  const app = requireActiveApplication(db, userId, applicationId);
  return db.transaction(() => addRoundInternal(userId, app, input, now, db))();
}

export interface RoundUpdateInput {
  name?: string;
  type?: string;
  customType?: string | null;
  notes?: string | null;
  /** undefined = leave schedule; null = remove linked event; object = create or update linked event. */
  event?: ScheduleInput | null;
}

export function updateRound(userId: string, roundId: string, input: RoundUpdateInput, now: Date = new Date(), db: DB = getDb()): RoundItem {
  const { round, app } = getRoundOwned(db, userId, roundId);
  assertEditable(app);
  const at = now.toISOString();
  const next = cleanRoundFields({
    name: input.name !== undefined ? input.name : round.name,
    type: input.type !== undefined ? input.type : round.type,
    customType: input.customType !== undefined ? input.customType : round.custom_type,
    notes: input.notes !== undefined ? input.notes : round.notes,
  });

  db.transaction(() => {
    db.prepare("UPDATE rounds SET name = ?, type = ?, custom_type = ?, notes = ?, updated_at = ? WHERE id = ?").run(
      next.name,
      next.type,
      next.customType,
      next.notes,
      at,
      round.id,
    );
    const linked = getRoundEvent(db, round.id);
    const mappedType = roundTypeToEventType(next.type);

    if (input.event === null) {
      if (linked) deleteEvent(userId, linked.id, now, db);
    } else if (input.event !== undefined) {
      if (linked) {
        updateEvent(userId, linked.id, { ...input.event, title: next.name, type: mappedType }, now, db);
      } else {
        createEvent(userId, { ...input.event, applicationId: app.id, roundId: round.id, title: next.name, type: mappedType }, now, db);
      }
    } else if (linked && (linked.title !== next.name || linked.type !== mappedType)) {
      updateEvent(userId, linked.id, { title: next.name, type: mappedType }, now, db, { skipActivity: true });
    }

    const changed =
      next.name !== round.name || next.type !== round.type || next.customType !== round.custom_type || next.notes !== round.notes;
    if (changed) {
      logActivity(db, {
        userId,
        applicationId: app.id,
        roundId: round.id,
        type: "round_updated",
        message: `Round updated: ${next.name}`,
        createdAt: at,
      });
      touchApplication(db, app.id, at);
    }
    rebuildApplicationFts(db, app.id);
  })();

  const row = db.prepare("SELECT * FROM rounds WHERE id = ?").get(roundId) as RoundRow;
  return mapRound(row, getRoundEvent(db, roundId), app);
}

export function deleteRound(userId: string, roundId: string, now: Date = new Date(), db: DB = getDb()): { keptEvent: boolean } {
  const { round, app } = getRoundOwned(db, userId, roundId);
  assertEditable(app);
  const at = now.toISOString();
  const linked = getRoundEvent(db, round.id);
  db.transaction(() => {
    // Events are independent entities: keep the calendar event and detach it from the deleted round.
    db.prepare("UPDATE events SET round_id = NULL, updated_at = ? WHERE round_id = ?").run(at, round.id);
    db.prepare("DELETE FROM rounds WHERE id = ?").run(round.id);
    const remaining = db.prepare("SELECT id FROM rounds WHERE application_id = ? ORDER BY position ASC").all(app.id) as Array<{ id: string }>;
    remaining.forEach((r, index) => db.prepare("UPDATE rounds SET position = ? WHERE id = ?").run(index, r.id));
    touchApplication(db, app.id, at);
    logActivity(db, {
      userId,
      applicationId: app.id,
      type: "round_deleted",
      message: linked ? `Round deleted: ${round.name} (its calendar event was kept)` : `Round deleted: ${round.name}`,
      createdAt: at,
    });
    rebuildApplicationFts(db, app.id);
  })();
  return { keptEvent: Boolean(linked) };
}

export function reorderRounds(userId: string, applicationId: string, orderedIds: string[], now: Date = new Date(), db: DB = getDb()): RoundItem[] {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  const existing = db.prepare("SELECT id FROM rounds WHERE application_id = ? ORDER BY position ASC").all(app.id) as Array<{ id: string }>;
  const existingIds = existing.map((r) => r.id);
  if (
    orderedIds.length !== existingIds.length ||
    new Set(orderedIds).size !== orderedIds.length ||
    !orderedIds.every((id) => existingIds.includes(id))
  ) {
    throw badRequest("The new round order does not match this application's rounds. Refresh and try again.");
  }
  const at = now.toISOString();
  db.transaction(() => {
    orderedIds.forEach((id, index) => db.prepare("UPDATE rounds SET position = ?, updated_at = ? WHERE id = ? AND application_id = ?").run(index, at, id, app.id));
    touchApplication(db, app.id, at);
    logActivity(db, {
      userId,
      applicationId: app.id,
      type: "rounds_reordered",
      message: "Hiring timeline reordered",
      createdAt: at,
    });
  })();
  return getApplicationRounds(db, app);
}

export interface NextRoundInput extends RoundCreateInput {}

export interface CompleteRoundInput {
  next: "create" | "existing" | "none" | "later";
  existingRoundId?: string | null;
  nextRound?: NextRoundInput | null;
}

export function completeRound(userId: string, roundId: string, input: CompleteRoundInput, now: Date = new Date(), db: DB = getDb()): RoundItem[] {
  const { round, app } = getRoundOwned(db, userId, roundId);
  assertEditable(app);
  const at = now.toISOString();
  if (round.status === "completed") throw conflict("This round is already completed.", { code: "ALREADY_COMPLETED" });

  db.transaction(() => {
    const linkedEvents = db.prepare("SELECT * FROM events WHERE round_id = ?").all(round.id) as EventRow[];
    let marked = false;
    for (const ev of linkedEvents) {
      if (ev.status === "scheduled") {
        updateEvent(userId, ev.id, { status: "completed" }, now, db, { skipActivity: true });
        marked = true;
      }
    }
    if (!marked) {
      db.prepare("UPDATE rounds SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?").run(at, at, round.id);
    }

    logActivity(db, {
      userId,
      applicationId: app.id,
      roundId: round.id,
      type: "round_completed",
      message: `Round completed: ${round.name}`,
      createdAt: at,
    });
    touchApplication(db, app.id, at);

    // Completing a round means the process has genuinely reached the interview stage.
    // Only advance early-stage applications; never overwrite an outcome or offer.
    if (app.status === "Saved" || app.status === "Applied" || app.status === "In Progress") {
      db.prepare("UPDATE applications SET status = 'Interviewing', updated_at = ? WHERE id = ?").run(at, app.id);
      logActivity(db, {
        userId,
        applicationId: app.id,
        roundId: round.id,
        type: "status_changed",
        message: `Status changed from ${app.status} to Interviewing`,
        metadata: { from: app.status, to: "Interviewing", automatic: true },
        createdAt: new Date(now.getTime() + 1).toISOString(),
      });
      rebuildApplicationFts(db, app.id);
    }

    if (input.next === "create") {
      if (!input.nextRound) throw unprocessable("Describe the next round before adding it.");
      addRoundInternal(userId, app, input.nextRound, now, db, round.id);
    } else if (input.next === "existing") {
      if (!input.existingRoundId) throw unprocessable("Choose which existing round comes next.");
      if (input.existingRoundId === round.id) throw unprocessable("Choose a different round.");
      const all = db.prepare("SELECT id, position FROM rounds WHERE application_id = ? ORDER BY position ASC").all(app.id) as Array<{ id: string; position: number }>;
      if (!all.some((r) => r.id === input.existingRoundId)) throw unprocessable("That round does not belong to this application.");
      const filtered = all.filter((r) => r.id !== input.existingRoundId);
      const currentIndex = filtered.findIndex((r) => r.id === round.id);
      const target = all.find((r) => r.id === input.existingRoundId)!;
      filtered.splice(currentIndex + 1, 0, target);
      filtered.forEach((r, index) => db.prepare("UPDATE rounds SET position = ?, updated_at = ? WHERE id = ?").run(index, at, r.id));
      logActivity(db, {
        userId,
        applicationId: app.id,
        roundId: input.existingRoundId,
        type: "rounds_reordered",
        message: `Next up: ${(db.prepare("SELECT name FROM rounds WHERE id = ?").get(input.existingRoundId) as { name: string }).name}`,
        createdAt: at,
      });
    }
  })();

  return getApplicationRounds(db, app);
}

export function reopenRound(userId: string, roundId: string, now: Date = new Date(), db: DB = getDb()): RoundItem {
  const { round, app } = getRoundOwned(db, userId, roundId);
  assertEditable(app);
  const at = now.toISOString();
  db.transaction(() => {
    const linked = getRoundEvent(db, round.id);
    if (linked && linked.status !== "scheduled") {
      updateEvent(userId, linked.id, { status: "scheduled" }, now, db, { skipActivity: true });
    } else if (linked) {
      db.prepare("UPDATE rounds SET status = 'scheduled', completed_at = NULL, updated_at = ? WHERE id = ?").run(at, round.id);
    } else {
      db.prepare("UPDATE rounds SET status = 'pending', completed_at = NULL, updated_at = ? WHERE id = ?").run(at, round.id);
    }
    logActivity(db, {
      userId,
      applicationId: app.id,
      roundId: round.id,
      type: "round_reopened",
      message: `Round reopened: ${round.name}`,
      createdAt: at,
    });
    touchApplication(db, app.id, at);
  })();
  const row = db.prepare("SELECT * FROM rounds WHERE id = ?").get(roundId) as RoundRow;
  return mapRound(row, getRoundEvent(db, roundId), app);
}

export function roundCompletionMessage(title: string, startsAt: string, status: EventStatus, tz: string): string {
  const when = formatDateTimeHuman(startsAt, tz);
  const dateKey = localDateKey(startsAt, tz);
  const today = localDateKey(new Date(), tz);
  const relative = dateKey === today ? "today" : dateKey < today ? "earlier" : "upcoming";
  return `${title} (${when}) is ${status}; it was ${relative}.`;
}

export { formatInTz };
