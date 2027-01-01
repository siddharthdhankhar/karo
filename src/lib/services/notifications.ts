import type { DB } from "../db";
import { getDb } from "../db";
import { badRequest, notFound, unprocessable } from "../errors";
import { emitNotification, getEffectivePrefs, newId, nowIso, type PrefValue } from "../core";
import { NOTIFICATION_TYPES, eventNotificationType, type NotificationType } from "../constants";
import { formatDateTimeHuman } from "../core";
import { CLOSED_STATUSES, FOLLOW_UP_STATUSES, getUserContext } from "./applications";
import { getDashboardData } from "./planning";
import { addDaysToDateKey, getLocalHour, getLocalWeekday, isoWeekKey, localDateKey, safeTimezone } from "../time";
import type { NotificationItem, NotificationPreferenceItem } from "../types";

interface NotificationRow {
  id: string;
  user_id: string;
  application_id: string | null;
  event_id: string | null;
  round_id: string | null;
  type: string;
  title: string;
  body: string;
  action_url: string | null;
  deliver_in_app: number;
  deliver_browser: number;
  read_at: string | null;
  dedupe_key: string;
  created_at: string;
}

function mapNotification(row: NotificationRow): NotificationItem {
  return {
    id: row.id,
    applicationId: row.application_id,
    eventId: row.event_id,
    roundId: row.round_id,
    type: row.type as NotificationType,
    title: row.title,
    body: row.body,
    actionUrl: row.action_url,
    deliverInApp: Boolean(row.deliver_in_app),
    deliverBrowser: Boolean(row.deliver_browser),
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

export function getNotificationPreferences(db: DB, userId: string): NotificationPreferenceItem[] {
  const prefs = getEffectivePrefs(db, userId);
  return NOTIFICATION_TYPES.map((meta) => ({
    type: meta.type,
    label: meta.label,
    description: meta.description,
    inApp: prefs[meta.type].inApp,
    browser: prefs[meta.type].browser,
  }));
}

export function updateNotificationPreferences(
  db: DB,
  userId: string,
  input: Array<{ type: string; inApp: boolean; browser: boolean }>,
): NotificationPreferenceItem[] {
  const validTypes = new Set<string>(NOTIFICATION_TYPES.map((t) => t.type));
  const upsert = db.prepare(
    `INSERT INTO notification_preferences (user_id, type, in_app, browser) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, type) DO UPDATE SET in_app = excluded.in_app, browser = excluded.browser`,
  );
  db.transaction(() => {
    for (const item of input) {
      if (!item || !validTypes.has(item.type)) continue;
      upsert.run(userId, item.type, item.inApp ? 1 : 0, item.browser ? 1 : 0);
    }
  })();
  return getNotificationPreferences(db, userId);
}

export interface NotificationListOptions {
  browser?: boolean;
  since?: string;
  unread?: boolean;
  limit?: number;
  sweep?: boolean;
  now?: Date;
}

export function listNotifications(db: DB, userId: string, options: NotificationListOptions = {}) {
  const now = options.now ?? new Date();
  if (options.sweep !== false && !options.browser) {
    runReminderSweep(db, now, userId);
  }
  if (options.browser) {
    const since = options.since && !Number.isNaN(new Date(options.since).getTime()) ? new Date(options.since).toISOString() : new Date(0).toISOString();
    const rows = db
      .prepare(
        `SELECT * FROM notifications WHERE user_id = ? AND deliver_browser = 1 AND created_at > ? ORDER BY created_at ASC LIMIT 40`,
      )
      .all(userId, since) as NotificationRow[];
    return { notifications: rows.map(mapNotification), unreadCount: 0, generatedAt: now.toISOString() };
  }
  const limit = Math.max(1, Math.min(200, options.limit ?? 100));
  const rows = options.unread
    ? (db
        .prepare("SELECT * FROM notifications WHERE user_id = ? AND deliver_in_app = 1 AND read_at IS NULL ORDER BY created_at DESC LIMIT ?")
        .all(userId, limit) as NotificationRow[])
    : (db.prepare("SELECT * FROM notifications WHERE user_id = ? AND deliver_in_app = 1 ORDER BY created_at DESC LIMIT ?").all(userId, limit) as NotificationRow[]);
  const unread = db.prepare("SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND deliver_in_app = 1 AND read_at IS NULL").get(userId) as { c: number };
  return { notifications: rows.map(mapNotification), unreadCount: Number(unread.c), generatedAt: now.toISOString() };
}

export function markNotificationsRead(db: DB, userId: string, input: { ids?: string[]; all?: boolean }, now: Date = new Date()): number {
  const at = now.toISOString();
  if (input.all) {
    const res = db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND deliver_in_app = 1 AND read_at IS NULL").run(at, userId);
    return res.changes;
  }
  const ids = Array.isArray(input.ids) ? input.ids.filter((id) => typeof id === "string").slice(0, 200) : [];
  if (!ids.length) throw badRequest("Choose at least one notification to mark as read.");
  const stmt = db.prepare("UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?");
  let count = 0;
  for (const id of ids) count += stmt.run(at, id, userId).changes;
  return count;
}

export function deleteNotification(db: DB, userId: string, notificationId: string): void {
  const res = db.prepare("DELETE FROM notifications WHERE id = ? AND user_id = ?").run(notificationId, userId);
  if (!res.changes) throw notFound("Notification not found.");
}

function relativeLabel(startsAt: string, now: Date): string {
  const diff = new Date(startsAt).getTime() - now.getTime();
  const minutes = Math.max(0, Math.round(diff / 60_000));
  if (minutes < 60) return `in ${Math.max(1, minutes)} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `in ${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}

function isAppActive(row: { deleted_at: string | null; archived_at: string | null; status: string }): boolean {
  return !row.deleted_at && !row.archived_at && !CLOSED_STATUSES.includes(row.status);
}

/**
 * Materialises due reminders and periodic summaries. Safe to call repeatedly:
 * every notification has a dedupe key and every reminder row is transitioned once.
 */
export function runReminderSweep(db: DB = getDb(), now: Date = new Date(), onlyUserId?: string): { processed: number; created: number } {
  const at = now.toISOString();
  let processed = 0;
  let created = 0;

  // 1. Due reminders.
  const reminders = (
    onlyUserId
      ? db.prepare("SELECT * FROM reminders WHERE status = 'pending' AND scheduled_for <= ? AND user_id = ? ORDER BY scheduled_for ASC").all(at, onlyUserId)
      : db.prepare("SELECT * FROM reminders WHERE status = 'pending' AND scheduled_for <= ? ORDER BY scheduled_for ASC").all(at)
  ) as Array<{
    id: string;
    user_id: string;
    event_id: string | null;
    application_id: string | null;
    offer_id: string | null;
    kind: "event" | "deadline" | "offer_deadline";
    offset_minutes: number;
    scheduled_for: string;
    status: string;
  }>;

  const mark = db.prepare("UPDATE reminders SET status = ?, sent_at = ?, cancelled_at = ? WHERE id = ? AND status = 'pending'");

  for (const rem of reminders) {
    processed += 1;
    let emitted = false;
    try {
      if (rem.kind === "event" && rem.event_id) {
        const ev = db
          .prepare(
            `SELECT e.*, a.company_name, a.role, a.deleted_at AS app_deleted_at, a.archived_at AS app_archived_at, a.status AS app_status
             FROM events e JOIN applications a ON a.id = e.application_id WHERE e.id = ? AND e.user_id = ?`,
          )
          .get(rem.event_id, rem.user_id) as
          | {
              id: string;
              application_id: string;
              round_id: string | null;
              type: string;
              title: string;
              starts_at: string;
              status: string;
              company_name: string;
              role: string;
              app_deleted_at: string | null;
              app_archived_at: string | null;
              app_status: string;
            }
          | undefined;
        if (!ev || ev.status !== "scheduled" || new Date(ev.starts_at).getTime() <= now.getTime() || !isAppActive({ deleted_at: ev.app_deleted_at, archived_at: ev.app_archived_at, status: ev.app_status })) {
          mark.run("cancelled", null, at, rem.id);
          continue;
        }
        const tz = getUserContext(db, rem.user_id).timezone;
        const when = formatDateTimeHuman(ev.starts_at, tz);
        const soon = relativeLabel(ev.starts_at, now);
        const type = eventNotificationType(ev.type, true);
        let heading = "Next round soon";
        if (["Interview", "Technical", "HR", "Managerial"].includes(ev.type)) heading = "Interview soon";
        else if (ev.type === "OA" || ev.type === "Assessment") heading = "OA soon";
        emitted = emitNotification(db, {
          userId: rem.user_id,
          type,
          title: `${heading} · ${ev.company_name}`,
          body: `${ev.title} (${ev.role}) starts ${soon} — ${when}.`,
          applicationId: ev.application_id,
          eventId: ev.id,
          roundId: ev.round_id,
          actionUrl: `/applications/${ev.application_id}?tab=timeline`,
          dedupeKey: `reminder:${rem.id}`,
          createdAt: at,
        });
      } else if (rem.kind === "deadline" && rem.application_id) {
        const app = db.prepare("SELECT * FROM applications WHERE id = ? AND user_id = ?").get(rem.application_id, rem.user_id) as
          | { id: string; company_name: string; role: string; deadline: string | null; deadline_type: string; deleted_at: string | null; archived_at: string | null; status: string }
          | undefined;
        if (!app || app.deadline_type !== "known" || !app.deadline || new Date(app.deadline).getTime() <= now.getTime() || !isAppActive(app)) {
          mark.run("cancelled", null, at, rem.id);
          continue;
        }
        const tz = getUserContext(db, rem.user_id).timezone;
        const when = formatDateTimeHuman(app.deadline, tz);
        emitted = emitNotification(db, {
          userId: rem.user_id,
          type: "deadline_approaching",
          title: `Deadline soon · ${app.company_name}`,
          body: `${app.role} deadline is ${relativeLabel(app.deadline, now)} — ${when}.`,
          applicationId: app.id,
          actionUrl: `/applications/${app.id}`,
          dedupeKey: `reminder:${rem.id}`,
          createdAt: at,
        });
      } else if (rem.kind === "offer_deadline" && rem.offer_id) {
        const offer = db.prepare("SELECT * FROM offers WHERE id = ? AND user_id = ?").get(rem.offer_id, rem.user_id) as
          | { id: string; application_id: string; acceptance_deadline: string | null; offer_status: string }
          | undefined;
        const app = offer
          ? (db.prepare("SELECT * FROM applications WHERE id = ? AND user_id = ?").get(offer.application_id, rem.user_id) as
              | { id: string; company_name: string; role: string; deleted_at: string | null; archived_at: string | null; status: string }
              | undefined)
          : undefined;
        if (!offer || !app || offer.offer_status !== "Pending" || !offer.acceptance_deadline || new Date(offer.acceptance_deadline).getTime() <= now.getTime() || !isAppActive(app)) {
          mark.run("cancelled", null, at, rem.id);
          continue;
        }
        const tz = getUserContext(db, rem.user_id).timezone;
        const when = formatDateTimeHuman(offer.acceptance_deadline, tz);
        emitted = emitNotification(db, {
          userId: rem.user_id,
          type: "offer_deadline",
          title: `Offer deadline soon · ${app.company_name}`,
          body: `Offer for ${app.role} must be accepted by ${when} (${relativeLabel(offer.acceptance_deadline, now)}).`,
          applicationId: app.id,
          actionUrl: `/applications/${app.id}?tab=offer`,
          dedupeKey: `reminder:${rem.id}`,
          createdAt: at,
        });
      }
    } catch (error) {
      console.error("[karo] Reminder processing failed:", error);
      continue;
    }
    if (emitted) created += 1;
    mark.run(emitted ? "sent" : "cancelled", emitted ? at : null, emitted ? null : at, rem.id);
  }

  // 2. Periodic checks per user.
  const users = (
    onlyUserId
      ? db.prepare("SELECT id, timezone, follow_up_days FROM users WHERE id = ?").all(onlyUserId)
      : db.prepare("SELECT id, timezone, follow_up_days FROM users").all()
  ) as Array<{ id: string; timezone: string; follow_up_days: number }>;

  for (const user of users) {
    try {
      const tz = safeTimezone(user.timezone);
      const todayKey = localDateKey(now, tz);
      const hour = getLocalHour(now, tz);

      // Follow-up suggestions: only for quiet, active applications; never sends anything.
      const apps = db
        .prepare("SELECT id, company_name, role, status, last_activity_at FROM applications WHERE user_id = ? AND deleted_at IS NULL AND archived_at IS NULL")
        .all(user.id) as Array<{ id: string; company_name: string; role: string; status: string; last_activity_at: string }>;
      for (const app of apps) {
        if (!FOLLOW_UP_STATUSES.includes(app.status)) continue;
        const inactiveDays = Math.floor((now.getTime() - new Date(app.last_activity_at).getTime()) / 86_400_000);
        if (inactiveDays < user.follow_up_days) continue;
        const inserted = emitNotification(db, {
          userId: user.id,
          type: "follow_up_reminder",
          title: `No activity for ${inactiveDays} day${inactiveDays === 1 ? "" : "s"} · ${app.company_name}`,
          body: `${app.role}: consider following up. KARO will never contact anyone for you.`,
          applicationId: app.id,
          actionUrl: `/applications/${app.id}`,
          dedupeKey: `followup:${app.id}:${app.last_activity_at}`,
          createdAt: at,
        });
        if (inserted) created += 1;
      }

      const prefs = getEffectivePrefs(db, user.id);
      const browserKey = `daily:${user.id}:${todayKey}`;
      const weeklyKey = `weekly:${user.id}:${isoWeekKey(todayKey)}`;
      const canDaily = hour >= 8 && (prefs.daily_summary.inApp || prefs.daily_summary.browser);
      const canWeekly = getLocalWeekday(now, tz) === 1 && hour >= 8 && (prefs.weekly_summary.inApp || prefs.weekly_summary.browser);
      const dailyExists = db.prepare("SELECT 1 FROM notifications WHERE dedupe_key = ?").get(browserKey);
      const weeklyExists = db.prepare("SELECT 1 FROM notifications WHERE dedupe_key = ?").get(weeklyKey);

      if ((canDaily && !dailyExists) || (canWeekly && !weeklyExists)) {
        const dash = getDashboardData(user.id, db, now);
        if (canDaily && !dailyExists) {
          const tomorrowKey = addDaysToDateKey(todayKey, 1);
          const tomorrow = dash.upcoming.filter((e) => localDateKey(e.startsAt, tz) === tomorrowKey).length;
          const todayCount = dash.today.filter((e) => new Date(e.startsAt).getTime() >= now.getTime()).length;
          if (todayCount + tomorrow > 0) {
            const inserted = emitNotification(db, {
              userId: user.id,
              type: "daily_summary",
              title: "Today in your recruitment workspace",
              body: `${todayCount} event${todayCount === 1 ? "" : "s"} left today and ${tomorrow} tomorrow. ${dash.needsAttention.length} item${dash.needsAttention.length === 1 ? "" : "s"} need attention.`,
              actionUrl: "/dashboard",
              dedupeKey: browserKey,
              createdAt: at,
            });
            if (inserted) created += 1;
          }
        }
        if (canWeekly && !weeklyExists && dash.stats.activeApplications > 0) {
          const inserted = emitNotification(db, {
            userId: user.id,
            type: "weekly_summary",
            title: "Your week in KARO",
            body: `${dash.stats.activeApplications} active application${dash.stats.activeApplications === 1 ? "" : "s"} · ${dash.stats.upcomingWeek} upcoming event${dash.stats.upcomingWeek === 1 ? "" : "s"} in 7 days · ${dash.stats.offers} offer${dash.stats.offers === 1 ? "" : "s"} · ${dash.stats.needsAttention} need${dash.stats.needsAttention === 1 ? "s" : ""} attention.`,
            actionUrl: "/dashboard",
            dedupeKey: weeklyKey,
            createdAt: at,
          });
          if (inserted) created += 1;
        }
      }
    } catch (error) {
      console.error("[karo] Periodic notification pass failed for user:", user.id, error);
    }
  }

  return { processed, created };
}
