import type { DB } from "../db";
import { getDb } from "../db";
import { endOfLocalDay, localDateKey } from "../time";
import { badRequest, conflict, notFound, unprocessable } from "../errors";
import { emitNotification, getOwnedApplication, logActivity, newId, nowIso, parseJson, rebuildApplicationFts, requireActiveApplication, touchApplication, type AppRow } from "../core";
import {
  APPLICATION_TYPES,
  PRIORITIES,
  SELECTABLE_STATUSES,
  SOURCE_TYPES,
  WORK_MODES,
  type ApplicationStatus,
  type ApplicationType,
  type Priority,
} from "../constants";
import { cleanWhitespace, normalizeCompanyKey, normalizeRoleKey } from "../company";
import { cancelApplicationReminders, resyncApplicationReminders, syncDeadlineReminders } from "../reminders";
import { deleteStoredFiles } from "../storage";
import { normalizeHttpUrl } from "../url";
import {
  effectiveOfferStatus,
  getLinks,
  getOfferRow,
  listApplicationDocuments,
  mapDocument,
  mapOffer,
  type OfferRow,
} from "./documents";
import { assertEditable, getApplicationEvents, getApplicationRounds, type EventRow } from "./events";
import { getJdMeta } from "./jd";
import type {
  ActivityItem,
  ApplicationCard,
  ApplicationDetail,
  ApplicationListResponse,
  AutoPriority,
  DuplicateMatch,
  EventItem,
  NextEventSummary,
  ResumeSnapshot,
} from "../types";

export const FOLLOW_UP_STATUSES = ["Applied", "In Progress", "Interviewing", "On Hold", "No Response"];
export const CLOSED_STATUSES = ["Rejected", "Withdrawn", "Cancelled"];

export interface UserContext {
  timezone: string;
  followUpDays: number;
  activeCount?: number;
}

export function getUserContext(db: DB, userId: string): UserContext {
  const row = db.prepare("SELECT timezone, follow_up_days FROM users WHERE id = ?").get(userId) as { timezone: string; follow_up_days: number } | undefined;
  return { timezone: row?.timezone || "UTC", followUpDays: row?.follow_up_days ?? 10 };
}

function relativeFuture(ms: number): string {
  const abs = Math.max(0, ms);
  const minutes = Math.round(abs / 60_000);
  if (minutes < 60) return `in ${Math.max(1, minutes)} min`;
  const hours = Math.round(abs / 3_600_000);
  if (hours < 24) return `in ${hours} ${hours === 1 ? "hour" : "hours"}`;
  const days = Math.round(abs / 86_400_000);
  return `in ${days} ${days === 1 ? "day" : "days"}`;
}

function relativePast(ms: number): string {
  const abs = Math.max(0, ms);
  const hours = Math.floor(abs / 3_600_000);
  if (hours < 1) return "less than an hour ago";
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(abs / 86_400_000);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function offerDeadlineAnchor(offer: OfferRow | undefined, now: Date): string | null {
  if (!offer || offer.offer_status !== "Pending" || !offer.acceptance_deadline) return null;
  return offer.acceptance_deadline;
}

export function buildSyntheticDeadlines(app: AppRow, offer: OfferRow | undefined): EventItem[] {
  if (app.deleted_at || app.archived_at || CLOSED_STATUSES.includes(app.status)) return [];
  const items: EventItem[] = [];
  if (app.deadline_type === "known" && app.deadline) {
    items.push({
      id: `deadline:${app.id}`,
      source: "deadline",
      applicationId: app.id,
      companyName: app.company_name,
      role: app.role,
      roundId: null,
      roundName: null,
      type: "Deadline",
      title: `${app.company_name} — Application deadline`,
      startsAt: app.deadline,
      endsAt: null,
      durationMinutes: null,
      allDay: false,
      location: null,
      meetingLink: null,
      notes: "",
      status: "scheduled",
      reminderOffsets: [1440, 60],
      originalStartsAt: null,
      rescheduledCount: 0,
      completedAt: null,
      createdAt: null,
    });
  }
  const offerAnchor = offerDeadlineAnchor(offer, new Date());
  if (offer && offerAnchor) {
    items.push({
      id: `offer_deadline:${offer.id}`,
      source: "offer_deadline",
      applicationId: app.id,
      companyName: app.company_name,
      role: app.role,
      roundId: null,
      roundName: null,
      type: "Offer deadline",
      title: `${app.company_name} — Offer acceptance deadline`,
      startsAt: offerAnchor,
      endsAt: null,
      durationMinutes: null,
      allDay: false,
      location: null,
      meetingLink: null,
      notes: "",
      status: "scheduled",
      reminderOffsets: [1440, 60],
      originalStartsAt: null,
      rescheduledCount: 0,
      completedAt: null,
      createdAt: null,
    });
  }
  return items;
}

interface ScheduledEventLite {
  id: string;
  round_id: string | null;
  type: string;
  title: string;
  starts_at: string;
  status: string;
}

function pickNextEvent(app: AppRow, events: ScheduledEventLite[], offer: OfferRow | undefined): NextEventSummary | null {
  if (app.deleted_at || app.archived_at || CLOSED_STATUSES.includes(app.status)) return null;
  const candidates: NextEventSummary[] = [];
  for (const ev of events) {
    if (ev.status !== "scheduled") continue;
    candidates.push({
      id: ev.id,
      source: "event",
      type: ev.type,
      title: ev.title,
      startsAt: ev.starts_at,
      status: "scheduled",
      roundId: ev.round_id,
    });
  }
  for (const synth of buildSyntheticDeadlines(app, offer)) {
    candidates.push({
      id: synth.id,
      source: synth.source,
      type: synth.type,
      title: synth.title,
      startsAt: synth.startsAt,
      status: "scheduled",
      roundId: null,
    });
  }
  candidates.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  return candidates[0] ?? null;
}

export interface AutoPriorityInput {
  app: AppRow;
  offer: OfferRow | undefined;
  events: ScheduledEventLite[];
  now: Date;
  followUpDays: number;
}

export function computeAutoPriority(input: AutoPriorityInput): AutoPriority {
  const { app, offer, events, now, followUpDays } = input;
  if (app.deleted_at || app.archived_at || CLOSED_STATUSES.includes(app.status)) {
    return { level: "Low", score: 0, reason: "Closed application", factors: [] };
  }
  const nowMs = now.getTime();
  const factors: Array<{ score: number; reason: string }> = [];

  const scheduled = events
    .filter((e) => e.status === "scheduled")
    .map((e) => ({ ...e, ms: new Date(e.starts_at).getTime() }))
    .sort((a, b) => a.ms - b.ms);

  let earliestEvent: (typeof scheduled)[number] | null = null;
  let latestEvent: (typeof scheduled)[number] | null = null;
  for (const ev of scheduled) {
    if (ev.ms < nowMs) {
      factors.push({
        score: 75,
        reason: `"${ev.title}" was scheduled ${relativePast(nowMs - ev.ms)} — outcome needed`,
      });
      if (!earliestEvent) earliestEvent = ev;
      break;
    }
  }
  if (!factors.some((f) => f.reason.includes("outcome needed"))) {
    const next = scheduled.find((e) => e.ms >= nowMs);
    if (next) {
      earliestEvent = next;
      const delta = next.ms - nowMs;
      const isInterview = ["Interview", "Technical", "HR", "Managerial"].includes(next.type);
      if (delta <= 2 * 86_400_000) {
        factors.push({ score: isInterview ? 60 : 45, reason: `${next.title} ${relativeFuture(delta)}` });
      } else if (delta <= 7 * 86_400_000) {
        factors.push({ score: isInterview ? 35 : 25, reason: `${next.title} ${relativeFuture(delta)}` });
      }
    }
  }

  // Known application deadline.
  if (app.deadline_type === "known" && app.deadline) {
    const dl = new Date(app.deadline).getTime();
    const delta = dl - nowMs;
    if (delta < 0) factors.push({ score: 65, reason: `Application deadline passed ${relativePast(-delta)}` });
    else if (delta <= 3 * 86_400_000) factors.push({ score: 55, reason: `Application deadline ${relativeFuture(delta)}` });
    else if (delta <= 7 * 86_400_000) factors.push({ score: 25, reason: `Application deadline ${relativeFuture(delta)}` });
  }

  // Offer acceptance deadline.
  if (offer && offer.offer_status === "Pending") {
    if (offer.acceptance_deadline) {
      const dl = new Date(offer.acceptance_deadline).getTime();
      const delta = dl - nowMs;
      if (delta < 0) factors.push({ score: 85, reason: "Offer acceptance deadline has passed — confirm your decision" });
      else if (delta <= 3 * 86_400_000) factors.push({ score: 80, reason: `Offer acceptance deadline ${relativeFuture(delta)}` });
      else factors.push({ score: 55, reason: `Offer awaiting your decision (deadline ${relativeFuture(delta)})` });
    } else {
      factors.push({ score: 50, reason: "Offer awaiting your decision" });
    }
  }

  if (app.status === "Interviewing") factors.push({ score: 15, reason: "In the interview stage" });
  else if (app.status === "In Progress") factors.push({ score: 8, reason: "Application in progress" });
  else if (app.status === "Offer" && !offer) factors.push({ score: 20, reason: "Marked as Offer — record the offer details" });

  const inactiveDays = Math.max(0, Math.floor((nowMs - new Date(app.last_activity_at).getTime()) / 86_400_000));
  if (FOLLOW_UP_STATUSES.includes(app.status) && inactiveDays >= followUpDays) {
    factors.push({ score: 12, reason: `No activity for ${inactiveDays} days — consider following up` });
  }

  factors.sort((a, b) => b.score - a.score);
  const score = Math.min(100, factors.reduce((sum, f) => sum + f.score, 0));
  const level: Priority = score >= 50 ? "High" : score >= 20 ? "Medium" : "Low";
  return {
    level,
    score,
    reason: factors[0]?.reason ?? "Nothing urgent right now",
    factors: factors.map((f) => f.reason),
  };
}

interface RoundStat {
  total: number;
  completed: number;
}

export interface CardBuildContext {
  eventsByApp: Map<string, ScheduledEventLite[]>;
  offerByApp: Map<string, OfferRow>;
  roundStats: Map<string, RoundStat>;
  now: Date;
  followUpDays: number;
}

export function loadCardContext(db: DB, userId: string, now: Date): CardBuildContext {
  const events = db
    .prepare("SELECT id, application_id, round_id, type, title, starts_at, status FROM events WHERE user_id = ?")
    .all(userId) as Array<ScheduledEventLite & { application_id: string }>;
  const eventsByApp = new Map<string, ScheduledEventLite[]>();
  for (const ev of events) {
    const list = eventsByApp.get(ev.application_id) ?? [];
    list.push(ev);
    eventsByApp.set(ev.application_id, list);
  }
  const offers = db.prepare("SELECT * FROM offers WHERE user_id = ?").all(userId) as OfferRow[];
  const offerByApp = new Map(offers.map((o) => [o.application_id, o]));
  const roundRows = db
    .prepare(
      `SELECT application_id,
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
       FROM rounds WHERE user_id = ? GROUP BY application_id`,
    )
    .all(userId) as Array<{ application_id: string; total: number; completed: number }>;
  const roundStats = new Map(roundRows.map((r) => [r.application_id, { total: Number(r.total), completed: Number(r.completed ?? 0) }]));
  return { eventsByApp, offerByApp, roundStats, now, followUpDays: 0 };
}

export function buildCard(db: DB, app: AppRow, ctx: CardBuildContext): ApplicationCard {
  const events = ctx.eventsByApp.get(app.id) ?? [];
  const offer = ctx.offerByApp.get(app.id);
  const roundStat = ctx.roundStats.get(app.id) ?? { total: 0, completed: 0 };
  const nextEvent = pickNextEvent(app, events, offer);
  const nowMs = ctx.now.getTime();
  const overdueEventCount = app.deleted_at || app.archived_at ? 0 : events.filter((e) => e.status === "scheduled" && new Date(e.starts_at).getTime() < nowMs).length;
  const autoPriority = computeAutoPriority({ app, offer, events, now: ctx.now, followUpDays: ctx.followUpDays });
  const inactiveDays = Math.max(0, Math.floor((nowMs - new Date(app.last_activity_at).getTime()) / 86_400_000));
  const inactiveFollowUp = !app.deleted_at && !app.archived_at && FOLLOW_UP_STATUSES.includes(app.status) && inactiveDays >= ctx.followUpDays;
  const urgentAttention = !app.deleted_at && !app.archived_at && autoPriority.level === "High";
  const needsAttention = urgentAttention || inactiveFollowUp || overdueEventCount > 0;
  const attentionReason = overdueEventCount > 0 ? autoPriority.factors.find((f) => f.includes("outcome needed")) ?? `${overdueEventCount} event${overdueEventCount > 1 ? "s" : ""} need an outcome` : autoPriority.reason;
  const snapshot = parseJson<ResumeSnapshot | null>(app.resume_snapshot, null);
  return {
    id: app.id,
    companyName: app.company_name,
    role: app.role,
    applicationType: app.application_type,
    status: app.status as ApplicationStatus,
    previousStatus: app.previous_status,
    priority: app.priority,
    autoPriority,
    jobDescriptionUrl: app.job_description_url,
    location: app.location,
    salary: app.salary,
    workMode: app.work_mode,
    dateApplied: app.date_applied,
    deadline: app.deadline,
    deadlineType: app.deadline_type,
    sourceType: app.source_type,
    sourceDetail: app.source_detail,
    referral: app.referral,
    contactPerson: app.contact_person,
    contactEmail: app.contact_email,
    resumeId: app.resume_id,
    resumeSnapshot: snapshot,
    offerEffectiveStatus: offer ? effectiveOfferStatus(offer, ctx.now).status : null,
    nextEvent,
    overdueEventCount,
    completedRounds: roundStat.completed,
    totalRounds: roundStat.total,
    roundCount: roundStat.total,
    eventCount: events.length,
    inactiveDays,
    needsAttention: needsAttention || (autoPriority.level === "High" && !app.deleted_at && !app.archived_at),
    attentionReason,
    createdAt: app.created_at,
    updatedAt: app.updated_at,
    lastActivityAt: app.last_activity_at,
    archivedAt: app.archived_at,
    deletedAt: app.deleted_at,
  };
}

export function getUserTimeContext(db: DB, userId: string): { tz: string; followUpDays: number } {
  const row = db.prepare("SELECT timezone, follow_up_days FROM users WHERE id = ?").get(userId) as { timezone: string; follow_up_days: number } | undefined;
  return { tz: row?.timezone || "UTC", followUpDays: row?.follow_up_days ?? 10 };
}

export function loadCards(db: DB, userId: string, now: Date = new Date()): { cards: ApplicationCard[]; ctx: CardBuildContext; tz: string; followUpDays: number } {
  const { tz, followUpDays } = getUserTimeContext(db, userId);
  const ctx = loadCardContext(db, userId, now);
  ctx.followUpDays = followUpDays;
  const rows = db
    .prepare("SELECT * FROM applications WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY created_at DESC")
    .all(userId) as AppRow[];
  return { cards: rows.map((row) => buildCard(db, row, ctx)), ctx, tz, followUpDays };
}

/* ---------------------------------- Search ---------------------------------- */

function ftsQuery(q: string): { sql: string; params: string[] } | null {
  const tokens = q.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!tokens.length) return null;
  const parts = tokens.slice(0, 12).map((token) => `"${token.replace(/"/g, "")}"*`);
  return { sql: parts.join(" AND "), params: [] };
}

function searchIds(db: DB, userId: string, q: string): Set<string> | null {
  const parsed = ftsQuery(q);
  if (!parsed) return null;
  try {
    const rows = db
      .prepare(
        `SELECT f.application_id AS id FROM applications_fts f
         JOIN applications a ON a.id = f.application_id
         WHERE applications_fts MATCH ? AND a.user_id = ?`,
      )
      .all(parsed.sql, userId) as Array<{ id: string }>;
    return new Set(rows.map((r) => r.id));
  } catch (error) {
    console.error("[karo] FTS query failed; falling back to substring matching:", error);
    return null;
  }
}

function fallbackTextMatch(card: ApplicationCard, q: string): boolean {
  const needle = q.toLowerCase().trim();
  if (!needle) return true;
  return [card.companyName, card.role, card.status, card.location ?? "", card.sourceType, card.sourceDetail ?? "", card.resumeSnapshot?.name ?? ""]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

export interface ApplicationListParams {
  q?: string;
  status?: string;
  type?: string;
  priority?: string;
  workMode?: string;
  upcoming?: string;
  deadline?: string;
  company?: string;
  role?: string;
  location?: string;
  sort?: string;
}

export function listApplications(userId: string, params: ApplicationListParams = {}, db: DB = getDb(), now: Date = new Date()): ApplicationListResponse {
  const { cards, tz, followUpDays } = loadCards(db, userId, now);
  const counts = {
    all: cards.length,
    byStatus: {} as Record<string, number>,
    byType: {} as Record<string, number>,
    byPriority: {} as Record<string, number>,
  };
  for (const c of cards) {
    counts.byStatus[c.status] = (counts.byStatus[c.status] ?? 0) + 1;
    counts.byType[c.applicationType] = (counts.byType[c.applicationType] ?? 0) + 1;
    counts.byPriority[c.priority] = (counts.byPriority[c.priority] ?? 0) + 1;
  }

  const q = (params.q ?? "").trim();
  let matchedIds: Set<string> | null = null;
  if (q) {
    matchedIds = searchIds(db, userId, q);
  }

  const nowMs = now.getTime();
  let filtered = cards.filter((card) => {
    if (q) {
      if (matchedIds) {
        if (!matchedIds.has(card.id)) return false;
      } else if (!fallbackTextMatch(card, q)) {
        return false;
      }
    }
    if (params.status && params.status !== "all") {
      const wanted = params.status.split(",").map((s) => s.trim());
      if (!wanted.includes(card.status)) return false;
    }
    if (params.type && params.type !== "all" && card.applicationType !== params.type) return false;
    if (params.priority && params.priority !== "all" && card.priority !== params.priority) return false;
    if (params.workMode && params.workMode !== "all" && card.workMode !== params.workMode) return false;
    if (params.company && !card.companyName.toLowerCase().includes(params.company.toLowerCase())) return false;
    if (params.role && !card.role.toLowerCase().includes(params.role.toLowerCase())) return false;
    if (params.location && !(card.location ?? "").toLowerCase().includes(params.location.toLowerCase())) return false;
    if (params.upcoming && params.upcoming !== "all") {
      const nextMs = card.nextEvent ? new Date(card.nextEvent.startsAt).getTime() : null;
      if (params.upcoming === "none") {
        if (card.nextEvent) return false;
      } else if (params.upcoming === "overdue") {
        if (nextMs === null || nextMs >= nowMs) return false;
      } else if (params.upcoming === "7d" || params.upcoming === "30d") {
        const days = params.upcoming === "7d" ? 7 : 30;
        if (nextMs === null || nextMs < nowMs || nextMs > nowMs + days * 86_400_000) return false;
      }
    }
    if (params.deadline && params.deadline !== "all") {
      const hasDeadline = card.deadlineType === "known" && Boolean(card.deadline);
      const dlMs = hasDeadline ? new Date(card.deadline!).getTime() : null;
      if (params.deadline === "none") {
        if (hasDeadline) return false;
      } else if (params.deadline === "known") {
        if (!hasDeadline) return false;
      } else if (params.deadline === "overdue") {
        if (dlMs === null || dlMs >= nowMs) return false;
      } else if (params.deadline === "7d" || params.deadline === "30d" || params.deadline === "today") {
        if (dlMs === null) return false;
        const limit = params.deadline === "today" ? tzEndOfTodayMs(now, tz) : nowMs + (params.deadline === "7d" ? 7 : 30) * 86_400_000;
        if (dlMs < nowMs || dlMs > limit) return false;
      }
    }
    return true;
  });

  const priorityRank: Record<string, number> = { High: 0, Medium: 1, Low: 2 };
  const eventMs = (c: ApplicationCard) => (c.nextEvent ? new Date(c.nextEvent.startsAt).getTime() : Number.POSITIVE_INFINITY);
  const sort = params.sort || "recently_added";
  filtered = [...filtered].sort((a, b) => {
    switch (sort) {
      case "recently_updated":
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      case "deadline": {
        const aHas = a.deadlineType === "known" && a.deadline ? 0 : 1;
        const bHas = b.deadlineType === "known" && b.deadline ? 0 : 1;
        if (aHas !== bHas) return aHas - bHas;
        return (a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY) - (b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY);
      }
      case "next_event":
        return eventMs(a) - eventMs(b);
      case "priority": {
        const rank = priorityRank[a.priority] - priorityRank[b.priority];
        if (rank !== 0) return rank;
        return eventMs(a) - eventMs(b);
      }
      default:
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
  });

  return { applications: filtered, total: filtered.length, counts, generatedAt: now.toISOString() };
}

function tzEndOfTodayMs(now: Date, tz: string): number {
  // Deadline "today" uses exact end-of-day boundaries in the user's timezone.
  return endOfLocalDay(localDateKey(now, tz), tz).getTime();
}

/* -------------------------------- Duplicates -------------------------------- */

export function checkDuplicates(userId: string, companyName: string, role: string, excludeId: string | null = null, db: DB = getDb()): DuplicateMatch[] {
  const companyKey = normalizeCompanyKey(companyName);
  const roleKey = normalizeRoleKey(role);
  if (!companyKey || !roleKey) return [];
  const rows = db
    .prepare("SELECT id, company_name, role, status, created_at FROM applications WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NULL")
    .all(userId) as Array<{ id: string; company_name: string; role: string; status: string; created_at: string }>;
  return rows
    .filter((r) => r.id !== excludeId && normalizeCompanyKey(r.company_name) === companyKey && normalizeRoleKey(r.role) === roleKey)
    .map((r) => ({ id: r.id, companyName: r.company_name, role: r.role, status: r.status, createdAt: r.created_at }));
}

/* ------------------------------ Input normalizers ------------------------------ */

function cleanStr(value: string | null | undefined, max: number, label: string): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) throw unprocessable(`${label} must be ${max} characters or fewer.`);
  return trimmed;
}

function cleanDateKey(value: string | null | undefined, label: string): string | null {
  const v = cleanStr(value, 20, label);
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw unprocessable(`${label} must be a valid date.`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw unprocessable(`${label} must be a valid date.`);
  return v;
}

function cleanUrl(value: string | null | undefined, label: string): string | null {
  const v = cleanStr(value, 2048, label);
  if (!v) return null;
  try {
    return normalizeHttpUrl(v);
  } catch (error) {
    throw unprocessable(`${label}: ${error instanceof Error ? error.message : "Enter a valid URL."}`);
  }
}

function resolveDeadline(input: { deadline?: string | null; deadlineType?: string | null }, old?: { deadline: string | null; deadline_type: string }): { deadline: string | null; deadlineType: "known" | "none" | "unknown" } {
  let type: string;
  if (input.deadlineType !== undefined && input.deadlineType !== null && input.deadlineType !== "") type = input.deadlineType;
  else if (input.deadline !== undefined) type = input.deadline ? "known" : "unknown";
  else type = old?.deadline_type ?? "unknown";
  if (!["known", "none", "unknown"].includes(type)) throw unprocessable("Choose a valid deadline option.");
  let deadline: string | null = input.deadline !== undefined ? input.deadline : old?.deadline ?? null;
  if (type === "known") {
    if (!deadline) throw unprocessable("Add the deadline date and time, or mark the deadline as no deadline / unknown.");
    const d = new Date(deadline);
    if (Number.isNaN(d.getTime())) throw unprocessable("Deadline is not a valid date and time.");
    deadline = d.toISOString();
  } else {
    deadline = null;
  }
  return { deadline, deadlineType: type as "known" | "none" | "unknown" };
}

function parseResumeSnapshot(row: ResumeRowForSnapshot | undefined, db: DB): ResumeSnapshot | null {
  if (!row) return null;
  const doc = row.document_id ? (db.prepare("SELECT id, file_name, mime_type, size FROM documents WHERE id = ?").get(row.document_id) as { id: string; file_name: string; mime_type: string; size: number } | undefined) : undefined;
  return {
    resumeId: row.id,
    name: row.name,
    version: row.version,
    documentId: row.document_id,
    fileName: doc?.file_name ?? null,
    mimeType: doc?.mime_type ?? null,
    size: doc?.size ?? null,
    isMaster: Boolean(row.is_master),
  };
}

interface ResumeRowForSnapshot {
  id: string;
  user_id: string;
  name: string;
  version: string | null;
  is_master: number;
  document_id: string | null;
  deleted_at: string | null;
}

function snapshotForResume(db: DB, userId: string, resumeId: string): ResumeSnapshot {
  const row = db.prepare("SELECT * FROM resumes WHERE id = ? AND user_id = ? AND deleted_at IS NULL").get(resumeId, userId) as ResumeRowForSnapshot | undefined;
  if (!row) throw unprocessable("The selected resume isn't available in your library. Refresh and try again.");
  return parseResumeSnapshot(row, db)!;
}

export interface ApplicationInput {
  companyName?: string;
  role?: string;
  applicationType?: string;
  status?: string;
  priority?: string;
  sourceType?: string;
  sourceDetail?: string | null;
  jobDescriptionUrl?: string | null;
  deadline?: string | null;
  deadlineType?: string | null;
  salary?: string | null;
  location?: string | null;
  workMode?: string | null;
  dateApplied?: string | null;
  resumeId?: string | null;
  referral?: string | null;
  contactPerson?: string | null;
  contactEmail?: string | null;
  notes?: string | null;
  allowDuplicate?: boolean;
}

export function createApplication(userId: string, input: ApplicationInput, now: Date = new Date(), db: DB = getDb()): ApplicationDetail {
  const company = cleanStr(input.companyName, 160, "Company name");
  if (!company) throw unprocessable("Company name is required.");
  const role = cleanStr(input.role, 160, "Role");
  if (!role) throw unprocessable("Role is required.");
  if (!input.applicationType || !APPLICATION_TYPES.includes(input.applicationType as ApplicationType)) {
    throw unprocessable("Choose Internship or Placement / Full-time.");
  }
  const status = input.status || "Saved";
  if (!SELECTABLE_STATUSES.includes(status as (typeof SELECTABLE_STATUSES)[number])) {
    throw unprocessable("Choose a valid application status.");
  }
  const priority = input.priority || "Medium";
  if (!PRIORITIES.includes(priority as Priority)) throw unprocessable("Choose a valid priority.");
  const sourceType = input.sourceType || "Off-campus";
  if (!SOURCE_TYPES.includes(sourceType as (typeof SOURCE_TYPES)[number])) throw unprocessable("Source must be On-campus or Off-campus.");
  const sourceDetail = sourceType === "Off-campus" ? cleanStr(input.sourceDetail, 80, "Source") : null;
  const workMode = input.workMode && WORK_MODES.includes(input.workMode as (typeof WORK_MODES)[number]) ? input.workMode : "Unspecified";
  const jobDescriptionUrl = cleanUrl(input.jobDescriptionUrl, "Application URL");
  const dateApplied = cleanDateKey(input.dateApplied, "Date applied");
  const contactEmail = cleanStr(input.contactEmail, 254, "Contact email");
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) throw unprocessable("Enter a valid contact email.");
  const deadline = resolveDeadline({ deadline: input.deadline, deadlineType: input.deadlineType });
  const notes = cleanStr(input.notes, 100_000, "Notes") ?? "";

  if (!input.allowDuplicate) {
    const duplicates = checkDuplicates(userId, company, role, null, db);
    if (duplicates.length) {
      throw conflict("You may already be tracking this application.", { code: "DUPLICATE_APPLICATION", duplicates });
    }
  }

  let resumeId: string | null = null;
  let snapshot: ResumeSnapshot | null = null;
  if (input.resumeId) {
    snapshot = snapshotForResume(db, userId, input.resumeId);
    resumeId = snapshot.resumeId;
  }

  const id = newId();
  const at = now.toISOString();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO applications
       (id, user_id, company_name, role, application_type, job_description_url, deadline, deadline_type, salary, location, work_mode, date_applied,
        resume_id, resume_snapshot, referral, contact_person, contact_email, notes, priority, source_type, source_detail, status, previous_status,
        archived_at, deleted_at, created_at, updated_at, last_activity_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)`,
    ).run(
      id,
      userId,
      company,
      role,
      input.applicationType,
      jobDescriptionUrl,
      deadline.deadline,
      deadline.deadlineType,
      cleanStr(input.salary, 120, "Salary / stipend"),
      cleanStr(input.location, 160, "Location"),
      workMode,
      dateApplied,
      resumeId,
      snapshot ? JSON.stringify(snapshot) : null,
      cleanStr(input.referral, 300, "Referral"),
      cleanStr(input.contactPerson, 160, "Contact person"),
      contactEmail,
      notes,
      priority,
      sourceType,
      sourceDetail,
      status,
      at,
      at,
      at,
    );
    logActivity(db, {
      userId,
      applicationId: id,
      type: "application_created",
      message: `Application added — ${company} · ${role}`,
      metadata: { status, priority, sourceType },
      createdAt: at,
    });
    if (snapshot) {
      logActivity(db, {
        userId,
        applicationId: id,
        type: "resume_linked",
        message: `Resume linked: ${snapshot.name}${snapshot.version ? ` ${snapshot.version}` : ""}`,
        createdAt: new Date(now.getTime() + 1).toISOString(),
      });
    }
    rebuildApplicationFts(db, id);
    const row = db.prepare("SELECT * FROM applications WHERE id = ?").get(id) as AppRow;
    syncDeadlineReminders(db, row, now);
  })();
  return getApplicationDetail(userId, id, db, now);
}

export function updateApplication(userId: string, applicationId: string, input: ApplicationInput, now: Date = new Date(), db: DB = getDb()): ApplicationDetail {
  const app = getOwnedApplication(db, userId, applicationId);
  assertEditable(app);
  const at = now.toISOString();
  const changes: string[] = [];

  const nextCompany = input.companyName !== undefined ? cleanStr(input.companyName, 160, "Company name") : app.company_name;
  if (!nextCompany) throw unprocessable("Company name is required.");
  const nextRole = input.role !== undefined ? cleanStr(input.role, 160, "Role") : app.role;
  if (!nextRole) throw unprocessable("Role is required.");
  const nextType = input.applicationType !== undefined ? input.applicationType : app.application_type;
  if (!APPLICATION_TYPES.includes(nextType as ApplicationType)) throw unprocessable("Choose Internship or Placement / Full-time.");
  const nextPriority = input.priority !== undefined ? input.priority : app.priority;
  if (!PRIORITIES.includes(nextPriority as Priority)) throw unprocessable("Choose a valid priority.");
  const nextStatus = input.status !== undefined ? input.status : app.status;
  if (nextStatus !== app.status) {
    if (!SELECTABLE_STATUSES.includes(nextStatus as (typeof SELECTABLE_STATUSES)[number])) throw unprocessable("That status can't be set here.");
  }
  const nextSourceType = input.sourceType !== undefined ? input.sourceType : app.source_type;
  if (!SOURCE_TYPES.includes(nextSourceType as (typeof SOURCE_TYPES)[number])) throw unprocessable("Source must be On-campus or Off-campus.");
  const nextSourceDetail = nextSourceType === "Off-campus" ? (input.sourceDetail !== undefined ? cleanStr(input.sourceDetail, 80, "Source") : app.source_detail) : null;
  const nextWorkMode = input.workMode !== undefined ? input.workMode : app.work_mode;
  if (!WORK_MODES.includes(nextWorkMode as (typeof WORK_MODES)[number])) throw unprocessable("Choose a valid work mode.");
  const nextUrl = input.jobDescriptionUrl !== undefined ? cleanUrl(input.jobDescriptionUrl, "Application URL") : app.job_description_url;
  const nextDateApplied = input.dateApplied !== undefined ? cleanDateKey(input.dateApplied, "Date applied") : app.date_applied;
  const nextSalary = input.salary !== undefined ? cleanStr(input.salary, 120, "Salary / stipend") : app.salary;
  const nextLocation = input.location !== undefined ? cleanStr(input.location, 160, "Location") : app.location;
  const nextReferral = input.referral !== undefined ? cleanStr(input.referral, 300, "Referral") : app.referral;
  const nextContact = input.contactPerson !== undefined ? cleanStr(input.contactPerson, 160, "Contact person") : app.contact_person;
  const nextContactEmail = input.contactEmail !== undefined ? cleanStr(input.contactEmail, 254, "Contact email") : app.contact_email;
  if (nextContactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextContactEmail)) throw unprocessable("Enter a valid contact email.");
  const nextNotes = input.notes !== undefined ? cleanStr(input.notes, 100_000, "Notes") ?? "" : app.notes;
  const deadlineResolved =
    input.deadline !== undefined || input.deadlineType !== undefined
      ? resolveDeadline({ deadline: input.deadline, deadlineType: input.deadlineType }, app)
      : { deadline: app.deadline, deadlineType: app.deadline_type };

  let nextResumeId = app.resume_id;
  let nextSnapshot = app.resume_snapshot;
  let resumeChanged = false;
  if (input.resumeId !== undefined && input.resumeId !== app.resume_id) {
    if (input.resumeId === null || input.resumeId === "") {
      nextResumeId = null;
      nextSnapshot = null;
    } else {
      const snap = snapshotForResume(db, userId, input.resumeId);
      nextResumeId = snap.resumeId;
      nextSnapshot = JSON.stringify(snap);
    }
    resumeChanged = true;
  }

  const statusChanged = nextStatus !== app.status;
  const priorityChanged = nextPriority !== app.priority;
  const deadlineChanged = deadlineResolved.deadline !== app.deadline || deadlineResolved.deadlineType !== app.deadline_type;
  const notesChanged = nextNotes !== app.notes;
  const trackedFields: Array<[string, unknown, unknown]> = [
    ["company", nextCompany, app.company_name],
    ["role", nextRole, app.role],
    ["type", nextType, app.application_type],
    ["url", nextUrl, app.job_description_url],
    ["salary", nextSalary, app.salary],
    ["location", nextLocation, app.location],
    ["workMode", nextWorkMode, app.work_mode],
    ["dateApplied", nextDateApplied, app.date_applied],
    ["sourceType", nextSourceType, app.source_type],
    ["sourceDetail", nextSourceDetail, app.source_detail],
    ["referral", nextReferral, app.referral],
    ["contactPerson", nextContact, app.contact_person],
    ["contactEmail", nextContactEmail, app.contact_email],
  ];
  for (const [name, a, b] of trackedFields) if (a !== b) changes.push(name);

  if (!statusChanged && !priorityChanged && !deadlineChanged && !notesChanged && !resumeChanged && !changes.length) {
    return getApplicationDetail(userId, applicationId, db, now);
  }

  db.transaction(() => {
    db.prepare(
      `UPDATE applications SET company_name = ?, role = ?, application_type = ?, job_description_url = ?, deadline = ?, deadline_type = ?, salary = ?, location = ?,
       work_mode = ?, date_applied = ?, resume_id = ?, resume_snapshot = ?, referral = ?, contact_person = ?, contact_email = ?, notes = ?, priority = ?,
       source_type = ?, source_detail = ?, status = ?, updated_at = ?, last_activity_at = ? WHERE id = ?`,
    ).run(
      nextCompany,
      nextRole,
      nextType,
      nextUrl,
      deadlineResolved.deadline,
      deadlineResolved.deadlineType,
      nextSalary,
      nextLocation,
      nextWorkMode,
      nextDateApplied,
      nextResumeId,
      nextSnapshot,
      nextReferral,
      nextContact,
      nextContactEmail,
      nextNotes,
      nextPriority,
      nextSourceType,
      nextSourceDetail,
      nextStatus,
      at,
      at,
      app.id,
    );

    if (statusChanged) {
      logActivity(db, {
        userId,
        applicationId: app.id,
        type: "status_changed",
        message: `Status changed from ${app.status} to ${nextStatus}`,
        metadata: { from: app.status, to: nextStatus },
        createdAt: at,
      });
    }
    if (priorityChanged) {
      logActivity(db, {
        userId,
        applicationId: app.id,
        type: "priority_changed",
        message: `Priority set to ${nextPriority} (manual)`,
        metadata: { from: app.priority, to: nextPriority, manual: true },
        createdAt: new Date(now.getTime() + 1).toISOString(),
      });
    }
    if (deadlineChanged) {
      const fmt = (iso: string | null) => (iso ? new Date(iso).toUTCString() : deadlineResolved.deadlineType === "none" ? "No deadline" : "Unknown");
      logActivity(db, {
        userId,
        applicationId: app.id,
        type: "deadline_changed",
        message: `Deadline changed from ${fmt(app.deadline)} to ${fmt(deadlineResolved.deadline)}`,
        metadata: { from: app.deadline, to: deadlineResolved.deadline, deadlineType: deadlineResolved.deadlineType },
        createdAt: new Date(now.getTime() + 2).toISOString(),
      });
      if (app.deadline !== deadlineResolved.deadline) {
        emitNotification(db, {
          userId,
          type: "schedule_change",
          title: `Deadline changed · ${nextCompany}`,
          body: `${nextRole}: deadline ${deadlineResolved.deadline ? `is now ${new Date(deadlineResolved.deadline).toUTCString()}` : deadlineResolved.deadlineType === "none" ? "removed (no deadline)" : "marked unknown"}.`,
          applicationId: app.id,
          actionUrl: `/applications/${app.id}`,
          dedupeKey: `deadline-changed:${app.id}:${at}:${Math.random().toString(36).slice(2, 8)}`,
          createdAt: at,
        });
      }
    }
    if (resumeChanged) {
      logActivity(db, {
        userId,
        applicationId: app.id,
        type: "resume_linked",
        message: nextSnapshot ? `Resume linked: ${parseJson<ResumeSnapshot | null>(nextSnapshot, null)?.name ?? "Resume"}` : "Resume association cleared",
        createdAt: new Date(now.getTime() + 3).toISOString(),
      });
    }
    if (notesChanged) {
      logActivity(db, { userId, applicationId: app.id, type: "notes_updated", message: "Notes updated", createdAt: new Date(now.getTime() + 4).toISOString(), coalesceWithinMs: 5 * 60_000 });
    }
    if (changes.length) {
      logActivity(db, {
        userId,
        applicationId: app.id,
        type: "details_updated",
        message: "Application details updated",
        metadata: { fields: changes },
        createdAt: new Date(now.getTime() + 5).toISOString(),
        coalesceWithinMs: 5 * 60_000,
      });
    }
    const updated = db.prepare("SELECT * FROM applications WHERE id = ?").get(app.id) as AppRow;
    if (deadlineChanged || statusChanged) syncDeadlineReminders(db, updated, now);
    rebuildApplicationFts(db, app.id);
  })();
  return getApplicationDetail(userId, applicationId, db, now);
}

export function updateNotes(userId: string, applicationId: string, notes: string, db: DB = getDb(), now: Date = new Date()) {
  const app = getOwnedApplication(db, userId, applicationId);
  assertEditable(app);
  if (typeof notes !== "string") throw unprocessable("Notes must be text.");
  if (notes.length > 100_000) throw unprocessable("Notes must be 100,000 characters or fewer.");
  const at = now.toISOString();
  db.transaction(() => {
    if (notes === app.notes) return;
    db.prepare("UPDATE applications SET notes = ?, updated_at = ?, last_activity_at = ? WHERE id = ?").run(notes, at, at, app.id);
    logActivity(db, { userId, applicationId: app.id, type: "notes_updated", message: "Notes updated", createdAt: at, coalesceWithinMs: 5 * 60_000 });
    rebuildApplicationFts(db, app.id);
  })();
  const row = db.prepare("SELECT notes, updated_at, last_activity_at FROM applications WHERE id = ?").get(app.id) as { notes: string; updated_at: string; last_activity_at: string };
  return { notes: row.notes, updatedAt: row.updated_at, lastActivityAt: row.last_activity_at };
}

export function archiveApplication(userId: string, applicationId: string, now: Date = new Date(), db: DB = getDb()): ApplicationDetail {
  const app = getOwnedApplication(db, userId, applicationId);
  if (app.archived_at) return getApplicationDetail(userId, applicationId, db, now);
  const at = now.toISOString();
  db.transaction(() => {
    db.prepare("UPDATE applications SET previous_status = ?, status = 'Archived', archived_at = ?, updated_at = ?, last_activity_at = ? WHERE id = ?").run(
      app.status,
      at,
      at,
      at,
      app.id,
    );
    cancelApplicationReminders(db, app.id, at);
    logActivity(db, { userId, applicationId: app.id, type: "archived", message: "Application moved to Archive", createdAt: at });
    rebuildApplicationFts(db, app.id);
  })();
  return getApplicationDetail(userId, applicationId, db, now);
}

export function unarchiveApplication(userId: string, applicationId: string, now: Date = new Date(), db: DB = getDb()): ApplicationDetail {
  const app = getOwnedApplication(db, userId, applicationId);
  if (!app.archived_at) throw conflict("This application isn't archived.", { code: "NOT_ARCHIVED" });
  const at = now.toISOString();
  const restoredStatus = app.previous_status && app.previous_status !== "Archived" ? app.previous_status : "Saved";
  db.transaction(() => {
    db.prepare("UPDATE applications SET status = ?, previous_status = NULL, archived_at = NULL, updated_at = ?, last_activity_at = ? WHERE id = ?").run(
      restoredStatus,
      at,
      at,
      app.id,
    );
    resyncApplicationReminders(db, app.id, now);
    logActivity(db, { userId, applicationId: app.id, type: "unarchived", message: `Restored from Archive to ${restoredStatus}`, createdAt: at });
    rebuildApplicationFts(db, app.id);
  })();
  return getApplicationDetail(userId, applicationId, db, now);
}

export function softDeleteApplication(userId: string, applicationId: string, now: Date = new Date(), db: DB = getDb()): void {
  const app = getOwnedApplication(db, userId, applicationId);
  if (app.deleted_at) return;
  const at = now.toISOString();
  db.transaction(() => {
    db.prepare("UPDATE applications SET deleted_at = ?, updated_at = ?, last_activity_at = ? WHERE id = ?").run(at, at, at, app.id);
    cancelApplicationReminders(db, app.id, at);
    logActivity(db, { userId, applicationId: app.id, type: "moved_to_trash", message: "Application moved to Trash (kept for 30 days)", createdAt: at });
  })();
}

export function restoreApplication(userId: string, applicationId: string, now: Date = new Date(), db: DB = getDb()): ApplicationDetail {
  const app = getOwnedApplication(db, userId, applicationId, { includeDeleted: true });
  if (!app.deleted_at) throw conflict("This application isn't in Trash.", { code: "NOT_TRASHED" });
  const at = now.toISOString();
  db.transaction(() => {
    db.prepare("UPDATE applications SET deleted_at = NULL, updated_at = ?, last_activity_at = ? WHERE id = ?").run(at, at, app.id);
    resyncApplicationReminders(db, app.id, now);
    logActivity(db, { userId, applicationId: app.id, type: "restored_from_trash", message: "Application restored from Trash", createdAt: at });
  })();
  return getApplicationDetail(userId, applicationId, db, now);
}

export function permanentlyDeleteApplication(userId: string, applicationId: string, db: DB = getDb()): void {
  const app = getOwnedApplication(db, userId, applicationId, { includeDeleted: true });
  if (!app.deleted_at) throw conflict("Move the application to Trash before deleting it permanently.", { code: "NOT_TRASHED" });
  const docs = db.prepare("SELECT storage_key FROM documents WHERE application_id = ? AND user_id = ?").all(app.id, userId) as Array<{ storage_key: string }>;
  db.prepare("DELETE FROM applications WHERE id = ? AND user_id = ?").run(app.id, userId);
  deleteStoredFiles(docs.map((d) => d.storage_key));
}

export function purgeExpiredTrash(userId: string, now: Date = new Date(), db: DB = getDb()): number {
  const cutoff = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const expired = db
    .prepare("SELECT id FROM applications WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at <= ?")
    .all(userId, cutoff) as Array<{ id: string }>;
  for (const row of expired) {
    try {
      permanentlyDeleteApplication(userId, row.id, db);
    } catch (error) {
      console.error("[karo] Failed to purge expired trashed application:", row.id, error);
    }
  }
  return expired.length;
}

export function emptyTrash(userId: string, db: DB = getDb()): number {
  const rows = db.prepare("SELECT id FROM applications WHERE user_id = ? AND deleted_at IS NOT NULL").all(userId) as Array<{ id: string }>;
  for (const row of rows) permanentlyDeleteApplication(userId, row.id, db);
  return rows.length;
}

export function getArchivedApplications(userId: string, db: DB = getDb(), now: Date = new Date()): ApplicationCard[] {
  const { tz: _tz, followUpDays } = getUserTimeContext(db, userId);
  const ctx = loadCardContext(db, userId, now);
  ctx.followUpDays = followUpDays;
  const rows = db
    .prepare("SELECT * FROM applications WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NOT NULL ORDER BY archived_at DESC")
    .all(userId) as AppRow[];
  return rows.map((row) => buildCard(db, row, ctx));
}

export interface TrashItem extends ApplicationCard {
  daysRemaining: number;
  purgeAt: string;
}

export function getTrashApplications(userId: string, db: DB = getDb(), now: Date = new Date()): TrashItem[] {
  purgeExpiredTrash(userId, now, db);
  const ctx = loadCardContext(db, userId, now);
  const rows = db.prepare("SELECT * FROM applications WHERE user_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC").all(userId) as AppRow[];
  return rows.map((row) => {
    const deletedMs = row.deleted_at ? new Date(row.deleted_at).getTime() : now.getTime();
    const purgeMs = deletedMs + 30 * 86_400_000;
    const daysRemaining = Math.max(0, Math.ceil((purgeMs - now.getTime()) / 86_400_000));
    return { ...buildCard(db, row, ctx), daysRemaining, purgeAt: new Date(purgeMs).toISOString() };
  });
}

/* ---------------------------------- Detail ---------------------------------- */

interface ActivityRow {
  id: string;
  application_id: string | null;
  round_id: string | null;
  event_id: string | null;
  type: string;
  message: string;
  metadata: string | null;
  created_at: string;
}

export function mapActivity(row: ActivityRow, extra?: { companyName?: string; role?: string }): ActivityItem {
  return {
    id: row.id,
    applicationId: row.application_id,
    roundId: row.round_id,
    eventId: row.event_id,
    type: row.type,
    message: row.message,
    metadata: parseJson<Record<string, unknown> | null>(row.metadata, null),
    createdAt: row.created_at,
    companyName: extra?.companyName,
    role: extra?.role,
  };
}

export function getApplicationDetail(userId: string, applicationId: string, db: DB = getDb(), now: Date = new Date()): ApplicationDetail {
  const app = getOwnedApplication(db, userId, applicationId);
  const { tz: _tz, followUpDays } = getUserTimeContext(db, userId);
  const ctx = loadCardContext(db, userId, now);
  ctx.followUpDays = followUpDays;
  const card = buildCard(db, app, ctx);
  const offerRow = getOfferRow(db, app.id);
  const rounds = getApplicationRounds(db, app);
  const events = getApplicationEvents(db, app);
  const documents = listApplicationDocuments(db, app.id);
  const links = getLinks(db, app.id);
  const activityRows = db
    .prepare("SELECT id, application_id, round_id, event_id, type, message, metadata, created_at FROM activities WHERE user_id = ? AND application_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 120")
    .all(userId, app.id) as ActivityRow[];
  const followUpSuggestion =
    !app.archived_at && FOLLOW_UP_STATUSES.includes(app.status) && card.inactiveDays >= followUpDays
      ? `No activity for ${card.inactiveDays} day${card.inactiveDays === 1 ? "" : "s"}. Consider following up.`
      : null;
  return {
    ...card,
    notes: app.notes,
    offer: mapOffer(offerRow, now),
    jd: getJdMeta(db, userId, app.id),
    rounds,
    events,
    documents,
    links,
    activities: activityRows.map((row) => mapActivity(row)),
    followUpSuggestion,
  };
}

export function getApplicationDetailForRoute(userId: string, applicationId: string, db: DB = getDb()): ApplicationDetail | null {
  try {
    return getApplicationDetail(userId, applicationId, db);
  } catch {
    return null;
  }
}

/* ---------------------------------- Export ---------------------------------- */

export function exportUserData(userId: string, db: DB = getDb(), now: Date = new Date()) {
  const user = db.prepare("SELECT id, email, name, timezone, focus, follow_up_days, created_at, updated_at FROM users WHERE id = ?").get(userId) as Record<string, unknown> | undefined;
  if (!user) throw notFound("User not found.");
  const apps = db.prepare("SELECT * FROM applications WHERE user_id = ? ORDER BY created_at ASC").all(userId) as Array<Record<string, unknown>>;
  const appIds = new Set(apps.map((a) => a.id as string));
  const parse = <T,>(v: unknown, fallback: T): T => {
    if (typeof v !== "string") return fallback;
    return parseJson<T>(v, fallback);
  };
  const rounds = db.prepare("SELECT * FROM rounds WHERE user_id = ? ORDER BY application_id, position").all(userId) as Array<Record<string, unknown>>;
  const events = db.prepare("SELECT * FROM events WHERE user_id = ? ORDER BY starts_at").all(userId) as Array<Record<string, unknown>>;
  const jds = db.prepare("SELECT * FROM job_descriptions WHERE user_id = ?").all(userId) as Array<Record<string, unknown>>;
  const offers = db.prepare("SELECT * FROM offers WHERE user_id = ?").all(userId) as Array<Record<string, unknown>>;
  const links = db.prepare("SELECT * FROM application_links WHERE user_id = ?").all(userId) as Array<Record<string, unknown>>;
  const docs = db.prepare("SELECT id, application_id, category, name, file_name, mime_type, size, created_at FROM documents WHERE user_id = ?").all(userId) as Array<Record<string, unknown>>;
  const resumes = db
    .prepare(
      `SELECT r.id, r.name, r.version, r.is_master, r.document_id, r.created_at, r.updated_at, r.deleted_at, d.file_name, d.mime_type, d.size
       FROM resumes r LEFT JOIN documents d ON d.id = r.document_id WHERE r.user_id = ? ORDER BY r.created_at`,
    )
    .all(userId) as Array<Record<string, unknown>>;
  const activities = db.prepare("SELECT id, application_id, round_id, event_id, type, message, metadata, created_at FROM activities WHERE user_id = ? ORDER BY created_at").all(userId) as Array<Record<string, unknown>>;
  const notifications = db.prepare("SELECT id, application_id, type, title, body, action_url, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at").all(userId) as Array<Record<string, unknown>>;
  const prefs = db.prepare("SELECT type, in_app, browser FROM notification_preferences WHERE user_id = ?").all(userId) as Array<Record<string, unknown>>;
  const reminders = db.prepare("SELECT id, event_id, application_id, kind, offset_minutes, scheduled_for, status, created_at, sent_at, cancelled_at FROM reminders WHERE user_id = ? ORDER BY scheduled_for").all(userId) as Array<Record<string, unknown>>;

  return {
    export: {
      product: "KARO",
      formatVersion: 1,
      exportedAt: now.toISOString(),
      timezone: user.timezone,
      note: "Stored document and resume file contents are not included in this JSON export; metadata and associations are included.",
    },
    user,
    notificationPreferences: prefs,
    applications: apps.map((a) => ({
      ...a,
      resume_snapshot: parse(a.resume_snapshot, null),
      rounds: rounds.filter((r) => r.application_id === a.id).map((r) => ({ ...r })),
      events: events.filter((e) => e.application_id === a.id),
      jobDescription: jds.find((j) => j.application_id === a.id) ?? null,
      offer: offers.find((o) => o.application_id === a.id) ?? null,
      links: links.filter((l) => l.application_id === a.id),
      documents: docs.filter((d) => d.application_id === a.id),
      activity: activities.filter((act) => act.application_id === a.id),
      notifications: notifications.filter((n) => n.application_id === a.id),
    })),
    jobDescriptions: jds.filter((j) => appIds.has(j.application_id as string)).map((j) => ({ ...j, summary: parse(j.summary_json, null) })),
    resumes,
    documents: docs,
    activities,
    notifications,
    reminders,
    events,
    rounds,
    offers,
    links,
  };
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function exportApplicationsCsv(userId: string, db: DB = getDb()): string {
  const rows = db.prepare("SELECT * FROM applications WHERE user_id = ? ORDER BY created_at ASC").all(userId) as AppRow[];
  const offerRows = db.prepare("SELECT * FROM offers WHERE user_id = ?").all(userId) as OfferRow[];
  const offersByApp = new Map(offerRows.map((o) => [o.application_id, o]));
  const headers = [
    "id", "company", "role", "application_type", "status", "priority", "source", "source_detail", "deadline", "deadline_type", "date_applied",
    "salary", "location", "work_mode", "referral", "contact_person", "contact_email", "application_url", "resume_used", "rounds_completed",
    "rounds_total", "offer_status", "offer_compensation", "offer_acceptance_deadline", "archived_at", "deleted_at", "created_at", "updated_at", "notes",
  ];
  const lines = [headers.join(",")];
  for (const app of rows) {
    const snapshot = parseJson<ResumeSnapshot | null>(app.resume_snapshot, null);
    const offer = offersByApp.get(app.id);
    const roundStats = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed FROM rounds WHERE application_id = ?").get(app.id) as { total: number; completed: number };
    const values = [
      app.id, app.company_name, app.role, app.application_type, app.status, app.priority, app.source_type, app.source_detail, app.deadline, app.deadline_type,
      app.date_applied, app.salary, app.location, app.work_mode, app.referral, app.contact_person, app.contact_email, app.job_description_url,
      snapshot ? `${snapshot.name}${snapshot.version ? ` ${snapshot.version}` : ""}` : "", roundStats.completed ?? 0, roundStats.total ?? 0,
      offer ? effectiveOfferStatus(offer).status : "", offer?.compensation ?? "", offer?.acceptance_deadline ?? "", app.archived_at, app.deleted_at, app.created_at, app.updated_at, app.notes,
    ];
    lines.push(values.map(csvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}`;
}
