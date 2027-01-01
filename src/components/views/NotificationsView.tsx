"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Clock3,
  RefreshCw,
  Settings2,
  Trash2,
} from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { NOTIFICATION_TYPE_MAP, type NotificationType } from "@/lib/constants";
import { cn, fmtDateTime, relativeTime } from "@/lib/format";
import type { NotificationListResponse, NotificationItem } from "@/lib/types";
import { Badge, EmptyState, ErrorNote, PageHeader, PageLoader, Segmented } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { notifyCountsChanged, useUser } from "@/components/AppShell";

const TYPE_TONE: Record<string, "red" | "amber" | "blue" | "violet" | "green" | "muted" | "accent"> = {
  deadline_approaching: "red",
  oa_scheduled: "blue",
  interview_scheduled: "violet",
  interview_approaching: "violet",
  next_round_scheduled: "amber",
  follow_up_reminder: "amber",
  daily_summary: "accent",
  weekly_summary: "accent",
  offer_deadline: "green",
  schedule_change: "blue",
};

function typeLabel(type: string): string {
  return NOTIFICATION_TYPE_MAP[type as NotificationType]?.label ?? type.replace(/_/g, " ");
}

export function NotificationsView() {
  const user = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const tz = user.timezone;

  const [data, setData] = useState<NotificationListResponse | null>(null);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async (mode: "initial" | "refresh" = "initial") => {
    if (mode === "initial") setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      const result = await api<NotificationListResponse>("/api/notifications?limit=150");
      setData(result);
      notifyCountsChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load("initial");
  }, [load]);

  useEffect(() => {
    const onFocus = () => load("refresh");
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  const unreadCount = data?.unreadCount ?? 0;
  const notifications = useMemo(() => {
    const list = data?.notifications ?? [];
    return filter === "unread" ? list.filter((item) => !item.readAt) : list;
  }, [data, filter]);

  async function markRead(ids: string[], all = false) {
    if (!all) setBusyId(ids[0] ?? null);
    else setMarkingAll(true);
    try {
      await api("/api/notifications/read", { method: "POST", body: all ? { all: true } : { ids } });
      const at = new Date().toISOString();
      setData((prev) =>
        prev
          ? {
              ...prev,
              unreadCount: all ? 0 : Math.max(0, prev.unreadCount - ids.filter((id) => prev.notifications.some((n) => n.id === id && !n.readAt)).length),
              notifications: prev.notifications.map((n) => (!all && !ids.includes(n.id) ? n : n.readAt ? n : { ...n, readAt: at })),
            }
          : prev,
      );
      notifyCountsChanged();
      if (all) toast("All notifications marked as read.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusyId(null);
      setMarkingAll(false);
    }
  }

  async function remove(item: NotificationItem) {
    setBusyId(item.id);
    try {
      await api(`/api/notifications/${item.id}`, { method: "DELETE" });
      setData((prev) =>
        prev
          ? {
              ...prev,
              unreadCount: item.readAt ? prev.unreadCount : Math.max(0, prev.unreadCount - 1),
              notifications: prev.notifications.filter((n) => n.id !== item.id),
            }
          : prev,
      );
      notifyCountsChanged();
      toast("Notification removed.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusyId(null);
    }
  }

  async function open(item: NotificationItem) {
    if (!item.readAt) {
      try {
        await api("/api/notifications/read", { method: "POST", body: { ids: [item.id] } });
        setData((prev) =>
          prev
            ? {
                ...prev,
                unreadCount: Math.max(0, prev.unreadCount - 1),
                notifications: prev.notifications.map((n) => (n.id === item.id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)),
              }
            : prev,
        );
        notifyCountsChanged();
      } catch {
        // Opening the destination is still useful even if marking read failed.
      }
    }
    if (item.actionUrl) router.push(item.actionUrl);
  }

  return (
    <div className="animate-rise">
      <PageHeader
        title="Notifications"
        subtitle="Reminders and summaries from your workspace. KARO only notifies you about things you saved or scheduled — it never invents deadlines."
        actions={
          <>
            <button type="button" onClick={() => load("refresh")} className="btn-secondary" disabled={refreshing}>
              <RefreshCw className={cn("size-4", refreshing && "animate-spin")} aria-hidden /> Refresh
            </button>
            <button type="button" onClick={() => markRead([], true)} className="btn-primary" disabled={markingAll || unreadCount === 0}>
              <CheckCheck className="size-4" aria-hidden /> Mark all read
            </button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `All${data ? ` (${data.notifications.length})` : ""}` },
            { value: "unread", label: `Unread${unreadCount ? ` (${unreadCount})` : ""}` },
          ]}
        />
        <Link href="/settings#notifications" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted transition-colors hover:text-accent">
          <Settings2 className="size-4" aria-hidden /> Notification preferences
        </Link>
      </div>

      {error ? <ErrorNote message={error} onRetry={() => load("initial")} /> : null}

      {loading ? (
        <PageLoader label="Loading notifications…" />
      ) : notifications.length === 0 ? (
        filter === "unread" && (data?.notifications.length ?? 0) > 0 ? (
          <EmptyState
            icon={<CheckCheck className="size-5" aria-hidden />}
            title="You're all caught up"
            description="No unread notifications right now."
            action={
              <button type="button" onClick={() => setFilter("all")} className="btn-secondary">
                Show all notifications
              </button>
            }
          />
        ) : (
          <EmptyState
            icon={<BellOff className="size-5" aria-hidden />}
            title="No notifications yet"
            description="When a deadline, interview or next round is coming up — or an application has been quiet for a while — reminders will appear here. Schedule a round or add a deadline to get started."
            action={
              <Link href="/applications" className="btn-primary">
                Go to applications <ArrowUpRight className="size-4" aria-hidden />
              </Link>
            }
          />
        )
      ) : (
        <ul className="space-y-2.5">
          {notifications.map((item) => {
            const unread = !item.readAt;
            const busy = busyId === item.id;
            const meta = NOTIFICATION_TYPE_MAP[item.type as NotificationType];
            return (
              <li
                key={item.id}
                className={cn(
                  "card relative flex flex-col gap-3 p-4 transition-colors sm:flex-row sm:items-start sm:gap-4 sm:p-5",
                  unread ? "border-accent/25 bg-accent/[0.035]" : "opacity-90",
                )}
              >
                <span
                  className={cn(
                    "absolute top-5 left-0 h-8 w-0.5 rounded-r-full",
                    unread ? "bg-accent" : "bg-transparent",
                  )}
                  aria-hidden
                />
                <div className="flex min-w-0 flex-1 items-start gap-3.5">
                  <div
                    className={cn(
                      "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border",
                      unread ? "border-accent/30 bg-accent/10 text-accent" : "border-line bg-panel-2 text-faint",
                    )}
                  >
                    <Bell className="size-4" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {unread ? (
                        <span className="rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-accent-ink uppercase">
                          New
                        </span>
                      ) : null}
                      <Badge tone={TYPE_TONE[item.type] ?? "muted"}>{meta?.label ?? typeLabel(item.type)}</Badge>
                      <span className="inline-flex items-center gap-1 text-[11.5px] text-faint" title={fmtDateTime(item.createdAt, tz, "dd MMM yyyy · h:mm a")}>
                        <Clock3 className="size-3" aria-hidden /> {relativeTime(item.createdAt)}
                      </span>
                    </div>
                    <h3 className={cn("mt-2 text-[15px] leading-snug font-bold", unread ? "text-ink" : "text-ink/80")}>{item.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted">{item.body}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {item.actionUrl ? (
                        <button type="button" onClick={() => open(item)} className="btn-secondary btn-sm">
                          Open <ArrowUpRight className="size-3.5" aria-hidden />
                        </button>
                      ) : null}
                      {unread ? (
                        <button type="button" onClick={() => markRead([item.id])} disabled={busy} className="btn-ghost btn-sm">
                          <Check className="size-3.5" aria-hidden /> Mark as read
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => remove(item)}
                        disabled={busy}
                        className="btn-ghost btn-sm ml-auto text-faint hover:text-red"
                        aria-label={`Delete notification: ${item.title}`}
                      >
                        <Trash2 className="size-3.5" aria-hidden /> Delete
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
