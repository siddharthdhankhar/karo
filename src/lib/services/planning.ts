import type { DB } from "../db";
import { getDb } from "../db";
import { parseJson, type AppRow } from "../core";
import { badRequest } from "../errors";
import { CLOSED_STATUSES, FOLLOW_UP_STATUSES, buildSyntheticDeadlines, loadCardContext, buildCard, getUserTimeContext } from "./applications";
import { effectiveOfferStatus, getOfferRow } from "./documents";
import type { ActivityItem, ApplicationCard, AttentionItem, CalendarData, DashboardData, EventItem } from "../types";
import { addDaysToDateKey, getLocalWeekday, localDateKey, startOfLocalDay, endOfLocalDay } from "../time";
import type { OfferRow } from "./documents";

interface CalendarEventRow {
  id: string;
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
  status: string;
  reminder_offsets: string;
  original_starts_at: string | null;
  rescheduled_count: number;
  completed_at: string | null;
  created_at: string;
  company_name: string;
  role: string;
  round_name: string | null;
}

const CLOSED_SQL = `('Rejected','Withdrawn','Cancelled')`;

function loadActiveRows(db: DB, userId: string): AppRow[] {
  return db.prepare("SELECT * FROM applications WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY created_at DESC").all(userId) as AppRow[];
}

function collectEvents(db: DB, userId: string, apps: AppRow[], startIso: string, endIso: string, includeClosed = false): EventItem[] {
  const rows = db
    .prepare(
      `SELECT e.id, e.application_id, e.round_id, e.type, e.title, e.starts_at, e.ends_at, e.duration_minutes, e.all_day, e.location, e.meeting_link,
              e.notes, e.status, e.reminder_offsets, e.original_starts_at, e.rescheduled_count, e.completed_at, e.created_at,
              a.company_name, a.role, r.name AS round_name
       FROM events e
       JOIN applications a ON a.id = e.application_id
       LEFT JOIN rounds r ON r.id = e.round_id
       WHERE e.user_id = ? AND a.deleted_at IS NULL AND a.archived_at IS NULL
         ${includeClosed ? "" : `AND a.status NOT IN ${CLOSED_SQL}`}
         AND e.starts_at >= ? AND e.starts_at < ?
       ORDER BY e.starts_at ASC`,
    )
    .all(userId, startIso, endIso) as CalendarEventRow[];
  const items: EventItem[] = rows.map((row) => ({
    id: row.id,
    source: "event",
    applicationId: row.application_id,
    companyName: row.company_name,
    role: row.role,
    roundId: row.round_id,
    roundName: row.round_name,
    type: row.type,
    title: row.title,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    durationMinutes: row.duration_minutes,
    allDay: Boolean(row.all_day),
    location: row.location,
    meetingLink: row.meeting_link,
    notes: row.notes,
    status: row.status as EventItem["status"],
    reminderOffsets: parseJson<number[]>(row.reminder_offsets, []),
    originalStartsAt: row.original_starts_at,
    rescheduledCount: row.rescheduled_count,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  }));

  const visibleApps = apps.filter((a) => a.deleted_at === null && a.archived_at === null && (includeClosed || !CLOSED_STATUSES.includes(a.status)));
  const offerRows = db.prepare("SELECT * FROM offers WHERE user_id = ?").all(userId) as OfferRow[];
  const offersByApp = new Map(offerRows.map((o) => [o.application_id, o]));
  for (const app of visibleApps) {
    for (const synth of buildSyntheticDeadlines(app, offersByApp.get(app.id))) {
      const ms = new Date(synth.startsAt).getTime();
      if (ms >= new Date(startIso).getTime() && ms < new Date(endIso).getTime()) items.push(synth);
    }
  }
  items.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  return items;
}

function parseRangeDate(value: string, label: string): Date {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) throw badRequest(`${label} is not a valid date.`);
  return d;
}

export function getCalendarData(userId: string, params: { start?: string; end?: string }, db: DB = getDb(), now: Date = new Date()): CalendarData {
  const start = params.start ? parseRangeDate(params.start, "Range start") : new Date(now.getTime() - 7 * 86_400_000);
  const end = params.end ? parseRangeDate(params.end, "Range end") : new Date(now.getTime() + 45 * 86_400_000);
  if (end.getTime() <= start.getTime()) throw badRequest("The calendar range end must be after its start.");
  if (end.getTime() - start.getTime() > 130 * 86_400_000) throw badRequest("Calendar ranges are limited to 130 days.");
  const apps = loadActiveRows(db, userId);
  const events = collectEvents(db, userId, apps, start.toISOString(), end.toISOString());
  const upcoming = collectEvents(db, userId, apps, now.toISOString(), new Date(now.getTime() + 7 * 86_400_000).toISOString()).filter(
    (e) => e.status === "scheduled",
  );
  const { tz } = getUserTimeContext(db, userId);
  return { generatedAt: now.toISOString(), timezone: tz, events, upcoming };
}

interface ActivityRow {
  id: string;
  application_id: string | null;
  round_id: string | null;
  event_id: string | null;
  type: string;
  message: string;
  metadata: string | null;
  created_at: string;
  company_name: string | null;
  role: string | null;
}

function eventGapLabel(ms: number, nowMs: number): string {
  const diff = ms - nowMs;
  if (diff < 0) {
    const mins = Math.round(-diff / 60_000);
    if (mins < 60) return `${Math.max(1, mins)} min ago`;
    const hrs = Math.floor(-diff / 3_600_000);
    if (hrs < 24) return `${hrs} hr${hrs === 1 ? "" : "s"} ago`;
    const days = Math.floor(-diff / 86_400_000);
    return `${days} day${days === 1 ? "" : "s"} ago`;
  }
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return `in ${Math.max(1, mins)} min`;
  const hrs = Math.round(diff / 3_600_000);
  if (hrs < 24) return `in ${hrs} hr${hrs === 1 ? "" : "s"}`;
  const days = Math.round(diff / 86_400_000);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}

export function getDashboardData(userId: string, db: DB = getDb(), now: Date = new Date()): DashboardData {
  const { tz, followUpDays } = getUserTimeContext(db, userId);
  const nowIso = now.toISOString();
  const todayKey = localDateKey(now, tz);
  const todayStart = startOfLocalDay(todayKey, tz);
  const todayEnd = endOfLocalDay(todayKey, tz);
  const tomorrowStart = startOfLocalDay(addDaysToDateKey(todayKey, 1), tz);
  const weekEnd = startOfLocalDay(addDaysToDateKey(todayKey, 8), tz);

  const apps = loadActiveRows(db, userId);
  const cardsCtx = loadCardContext(db, userId, now);
  cardsCtx.followUpDays = followUpDays;
  const cards = apps.map((app) => buildCard(db, app, cardsCtx));
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const appById = new Map(apps.map((a) => [a.id, a]));

  const today = collectEvents(db, userId, apps, todayStart.toISOString(), todayEnd.toISOString());
  const upcomingWindow = collectEvents(db, userId, apps, tomorrowStart.toISOString(), weekEnd.toISOString());
  const upcoming = upcomingWindow.filter((e) => e.status === "scheduled");
  const next7 = collectEvents(db, userId, apps, nowIso, new Date(now.getTime() + 7 * 86_400_000).toISOString()).filter((e) => e.status === "scheduled");

  const nowMs = now.getTime();
  const attention: AttentionItem[] = [];
  const seen = new Set<string>();
  const pushAttention = (item: AttentionItem) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    attention.push(item);
  };

  const scheduled = collectEvents(db, userId, apps, new Date(nowMs - 60 * 86_400_000).toISOString(), new Date(nowMs + 8 * 86_400_000).toISOString()).filter(
    (e) => e.source === "event" && e.status === "scheduled",
  );

  // Overdue scheduled events first: KARO never marks them complete on its own.
  for (const ev of scheduled) {
    const ms = new Date(ev.startsAt).getTime();
    if (ms < nowMs) {
      pushAttention({
        id: `outcome:${ev.id}`,
        kind: "outcome",
        severity: "high",
        title: `${ev.title} needs an outcome`,
        reason: `Scheduled ${eventGapLabel(ms, nowMs)}. Mark it completed, missed, cancelled or rescheduled.`,
        applicationId: ev.applicationId,
        companyName: ev.companyName,
        role: ev.role,
        eventId: ev.id,
        dueAt: ev.startsAt,
      });
    } else if (ms <= nowMs + 2 * 86_400_000) {
      pushAttention({
        id: `event-soon:${ev.id}`,
        kind: "event",
        severity: ms <= nowMs + 24 * 3_600_000 ? "high" : "medium",
        title: `${ev.title} ${eventGapLabel(ms, nowMs)}`,
        reason: `${ev.companyName} · ${ev.role}`,
        applicationId: ev.applicationId,
        companyName: ev.companyName,
        role: ev.role,
        eventId: ev.id,
        dueAt: ev.startsAt,
      });
    }
  }

  for (const app of apps) {
    const card = cardById.get(app.id);
    if (!card) continue;
    if (app.deadline_type === "known" && app.deadline) {
      const ms = new Date(app.deadline).getTime();
      if (ms < nowMs) {
        pushAttention({
          id: `deadline:${app.id}`,
          kind: "deadline",
          severity: "high",
          title: `Deadline passed for ${app.company_name}`,
          reason: `${app.role} · deadline was ${eventGapLabel(ms, nowMs)}. Update the application if anything changed.`,
          applicationId: app.id,
          companyName: app.company_name,
          role: app.role,
          eventId: null,
          dueAt: app.deadline,
        });
      } else if (ms <= nowMs + 3 * 86_400_000) {
        pushAttention({
          id: `deadline:${app.id}`,
          kind: "deadline",
          severity: ms <= nowMs + 24 * 3_600_000 ? "high" : "medium",
          title: `Deadline ${eventGapLabel(ms, nowMs)} — ${app.company_name}`,
          reason: app.role,
          applicationId: app.id,
          companyName: app.company_name,
          role: app.role,
          eventId: null,
          dueAt: app.deadline,
        });
      }
    }
    const offer = cardsCtx.offerByApp.get(app.id);
    if (offer && offer.offer_status === "Pending") {
      const eff = effectiveOfferStatus(offer, now);
      const ms = offer.acceptance_deadline ? new Date(offer.acceptance_deadline).getTime() : null;
      if (ms !== null && ms < nowMs) {
        pushAttention({
          id: `offer:${offer.id}`,
          kind: "offer",
          severity: "high",
          title: `Offer acceptance deadline passed — ${app.company_name}`,
          reason: `${app.role} · decide whether to accept or decline and record it.`,
          applicationId: app.id,
          companyName: app.company_name,
          role: app.role,
          eventId: null,
          dueAt: offer.acceptance_deadline,
        });
      } else if (ms !== null && ms <= nowMs + 3 * 86_400_000) {
        pushAttention({
          id: `offer:${offer.id}`,
          kind: "offer",
          severity: "high",
          title: `Offer deadline ${eventGapLabel(ms, nowMs)} — ${app.company_name}`,
          reason: `${app.role} · ${eff.status === "Expired" ? "expired" : "awaiting your decision"}.`,
          applicationId: app.id,
          companyName: app.company_name,
          role: app.role,
          eventId: null,
          dueAt: offer.acceptance_deadline,
        });
      } else if (ms === null) {
        pushAttention({
          id: `offer:${offer.id}`,
          kind: "offer",
          severity: "medium",
          title: `Offer awaiting your decision — ${app.company_name}`,
          reason: `${app.role} · no acceptance deadline is recorded.`,
          applicationId: app.id,
          companyName: app.company_name,
          role: app.role,
          eventId: null,
          dueAt: null,
        });
      }
    }
    if (FOLLOW_UP_STATUSES.includes(app.status) && card.inactiveDays >= followUpDays) {
      pushAttention({
        id: `inactivity:${app.id}`,
        kind: "inactivity",
        severity: "medium",
        title: `No activity for ${card.inactiveDays} day${card.inactiveDays === 1 ? "" : "s"} — ${app.company_name}`,
        reason: `${app.role} · consider following up.`,
        applicationId: app.id,
        companyName: app.company_name,
        role: app.role,
        eventId: null,
        dueAt: card.lastActivityAt,
      });
    }
  }
  attention.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "high" ? -1 : 1;
    return (a.dueAt ? new Date(a.dueAt).getTime() : Number.POSITIVE_INFINITY) - (b.dueAt ? new Date(b.dueAt).getTime() : Number.POSITIVE_INFINITY);
  });

  const changeRows = db
    .prepare(
      `SELECT ac.id, ac.application_id, ac.round_id, ac.event_id, ac.type, ac.message, ac.metadata, ac.created_at, a.company_name, a.role
       FROM activities ac JOIN applications a ON a.id = ac.application_id
       WHERE ac.user_id = ? AND a.deleted_at IS NULL
       ORDER BY ac.created_at DESC, ac.rowid DESC LIMIT 10`,
    )
    .all(userId) as ActivityRow[];
  const recentChanges: ActivityItem[] = changeRows.map((row) => ({
    id: row.id,
    applicationId: row.application_id,
    roundId: row.round_id,
    eventId: row.event_id,
    type: row.type,
    message: row.message,
    metadata: parseJson<Record<string, unknown> | null>(row.metadata, null),
    createdAt: row.created_at,
    companyName: row.company_name,
    role: row.role,
  }));

  const dateKey = localDateKey(now, tz);
  const weekday = getLocalWeekday(now, tz);
  const weekStart = startOfLocalDay(addDaysToDateKey(dateKey, -(weekday - 1)), tz);
  const roundsCompleted = db
    .prepare("SELECT COUNT(*) AS c FROM rounds WHERE user_id = ? AND status = 'completed' AND completed_at >= ?")
    .get(userId, weekStart.toISOString()) as { c: number };

  const stats = {
    activeApplications: cards.length,
    interviewing: cards.filter((c) => c.status === "Interviewing").length,
    offers: cards.filter((c) => c.status === "Offer" || c.offerEffectiveStatus === "Pending").length,
    upcomingWeek: next7.length,
    needsAttention: attention.length,
    roundsCompletedThisWeek: Number(roundsCompleted.c ?? 0),
  };

  return {
    generatedAt: now.toISOString(),
    timezone: tz,
    todayKey,
    today,
    upcoming,
    needsAttention: attention.slice(0, 12),
    recentChanges,
    stats,
    activeApplications: cards,
  };
}

export function getActiveApplicationsFromDashboard(data: DashboardData): ApplicationCard[] {
  return data.activeApplications;
}
