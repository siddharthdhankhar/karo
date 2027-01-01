"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BellRing,
  BriefcaseBusiness,
  CalendarDays,
  CircleAlert,
  Clock3,
  Flame,
  Plus,
  Sparkles,
  Trophy,
} from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { cn, fmtDate, fmtDateTime, fmtTime, relativeTime } from "@/lib/format";
import type { DashboardData, EventItem } from "@/lib/types";
import { Badge, EmptyState, ErrorNote, PageHeader, PageLoader, StatusBadge } from "@/components/ui";
import { useUser } from "@/components/AppShell";

const EVENT_TONE: Record<string, string> = {
  Interview: "violet",
  Technical: "violet",
  HR: "violet",
  Managerial: "violet",
  OA: "blue",
  Assessment: "blue",
  Assignment: "amber",
  GD: "amber",
  Hackathon: "amber",
  Deadline: "red",
  "Offer deadline": "green",
  Other: "neutral",
};

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function eventHref(event: EventItem, tab: string): string {
  return event.source === "event" ? `/applications/${event.applicationId}?tab=${event.roundId ? "timeline" : "events"}` : `/applications/${event.applicationId}?tab=${tab}`;
}

export function DashboardView() {
  const user = useUser();
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await api<DashboardData>("/api/dashboard");
      setData(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  if (loading) return <PageLoader label="Assembling your day…" />;
  if (error && !data) return <ErrorNote message={error} onRetry={() => { setLoading(true); load(); }} />;
  if (!data) return null;

  const tz = data.timezone || user.timezone;
  const firstName = user.name.split(" ")[0];
  const todayEvents = data.today.filter((e) => e.status === "scheduled" || e.status === "completed");
  const nextUp = [...data.upcoming].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  const hasApps = data.activeApplications.length > 0;

  const stats = [
    { label: "Active applications", value: data.stats.activeApplications, icon: BriefcaseBusiness, tone: "text-accent", href: "/applications" },
    { label: "Interviewing", value: data.stats.interviewing, icon: Flame, tone: "text-violet", href: "/applications?status=Interviewing" },
    { label: "Offers", value: data.stats.offers, icon: Trophy, tone: "text-green", href: "/applications?status=Offer" },
    { label: "Need attention", value: data.stats.needsAttention, icon: BellRing, tone: data.stats.needsAttention > 0 ? "text-amber" : "text-muted", href: "/applications" },
  ];

  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow={fmtDate(new Date().toISOString(), tz, "EEEE · dd MMMM yyyy")}
        title={`${greeting()}, ${firstName}.`}
        subtitle={hasApps ? "Here's what's happening across your applications — and what needs you next." : "Let's get your first application into KARO."}
        actions={
          <>
            <Link href="/calendar" className="btn-secondary">
              <CalendarDays className="size-4" aria-hidden /> Calendar
            </Link>
            <Link href="/applications?new=1" className="btn-primary">
              <Plus className="size-4" aria-hidden /> Quick add
            </Link>
          </>
        }
      />

      {!hasApps ? (
        <div className="card relative overflow-hidden p-6 sm:p-10">
          <div className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-accent/10 blur-3xl" aria-hidden />
          <div className="relative max-w-2xl">
            <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-accent">
              <Sparkles className="size-5" aria-hidden />
            </div>
            <h2 className="text-balance text-2xl font-extrabold tracking-tight text-ink sm:text-[28px]">Your workspace is ready. Add something you&apos;re working on.</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Start with one application. KARO will then track its rounds, deadlines and next steps, and tell you what to do next — no spreadsheets, no guessing.
            </p>
            <div className="mt-7 flex flex-col gap-2.5 sm:flex-row">
              <Link href="/applications?new=1" className="btn-primary px-5 py-3">
                <Plus className="size-4" aria-hidden /> Add your first application
              </Link>
              <Link href="/resumes" className="btn-secondary px-5 py-3">
                Upload a resume first <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              {[
                { step: "01", title: "Add an application", text: "Company, role, deadline and the resume you used. Takes under a minute." },
                { step: "02", title: "Map its rounds", text: "Add interviews, OAs or assignments with real dates — or pull them from the JD." },
                { step: "03", title: "Follow your day", text: "Dashboard and calendar show what's next. Reminders arrive before it's too late." },
              ].map((item) => (
                <div key={item.step} className="rounded-2xl border border-line bg-panel-2 p-4">
                  <span className="font-mono text-[11px] font-bold text-accent">{item.step}</span>
                  <p className="mt-2 text-sm font-bold text-ink">{item.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {stats.map((stat) => (
              <Link key={stat.label} href={stat.href} className="card group p-4 transition-colors hover:border-line-strong sm:p-5">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-semibold tracking-wide text-muted">{stat.label}</p>
                  <stat.icon className={cn("size-4", stat.tone)} aria-hidden />
                </div>
                <p className="mt-2 text-[30px] leading-none font-extrabold tracking-tight text-ink">{stat.value}</p>
                <p className="mt-2 text-[11.5px] text-faint">
                  {stat.label === "Needs attention" && stat.value > 0
                    ? "Look below — these need a decision"
                    : stat.label === "Active applications"
                      ? `${data.stats.upcomingWeek} event${data.stats.upcomingWeek === 1 ? "" : "s"} in the next 7 days`
                      : stat.label === "Interviewing"
                        ? "In active interview loops"
                        : "Waiting on your decision"}
                </p>
              </Link>
            ))}
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-[1.55fr_1fr]">
            <div className="space-y-5">
              {/* Needs attention */}
              <section className="card overflow-hidden" aria-labelledby="attention-heading">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <div className="flex items-center gap-2.5">
                    <BellRing className="size-[18px] text-amber" aria-hidden />
                    <h2 id="attention-heading" className="text-[15px] font-bold text-ink">Needs attention</h2>
                    {data.needsAttention.length > 0 ? <Badge tone="amber">{data.needsAttention.length}</Badge> : null}
                  </div>
                </div>
                {data.needsAttention.length === 0 ? (
                  <div className="flex items-center gap-3 px-5 py-6 text-sm text-muted">
                    <div className="flex size-9 items-center justify-center rounded-xl border border-green/25 bg-green/10 text-green">
                      <Sparkles className="size-4" aria-hidden />
                    </div>
                    You&apos;re all caught up. Nothing needs a decision from you right now.
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {data.needsAttention.map((item) => (
                      <li key={`${item.kind}-${item.id}`}>
                        <Link href={`/applications/${item.applicationId}`} className="group flex items-start gap-3.5 px-5 py-3.5 transition-colors hover:bg-panel-2">
                          <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", item.severity === "high" ? "bg-red shadow-[0_0_0_4px_rgba(255,138,128,0.12)]" : "bg-amber shadow-[0_0_0_4px_rgba(245,196,94,0.10)]")} aria-hidden />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <p className="text-sm font-bold text-ink">{item.companyName}</p>
                              <span className="text-xs text-faint">·</span>
                              <p className="truncate text-sm text-muted">{item.role}</p>
                            </div>
                            <p className="mt-1 text-sm leading-snug text-ink/90">{item.title}</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-muted">{item.reason}</p>
                          </div>
                          {item.dueAt ? (
                            <span className={cn("hidden shrink-0 rounded-lg border px-2 py-1 text-[11px] font-semibold sm:inline-flex", item.severity === "high" ? "border-red/25 bg-red/8 text-red" : "border-line bg-panel-2 text-muted")}>
                              {relativeTime(item.dueAt)}
                            </span>
                          ) : null}
                          <ArrowUpRight className="mt-1 size-4 shrink-0 text-faint transition-colors group-hover:text-accent" aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Active applications */}
              <section className="card overflow-hidden" aria-labelledby="active-heading">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <h2 id="active-heading" className="text-[15px] font-bold text-ink">Your active applications</h2>
                  <Link href="/applications" className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent hover:underline">
                    View all <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </div>
                <ul className="divide-y divide-line">
                  {[...data.activeApplications]
                    .sort((a, b) => Number(b.needsAttention) - Number(a.needsAttention) || b.autoPriority.score - a.autoPriority.score)
                    .slice(0, 7)
                    .map((app) => (
                      <li key={app.id}>
                        <Link href={`/applications/${app.id}`} className="group flex flex-col gap-2 px-5 py-3.5 transition-colors hover:bg-panel-2 sm:flex-row sm:items-center sm:gap-4">
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line bg-panel-2 text-[12px] font-bold text-muted" aria-hidden>
                              {app.companyName.slice(0, 2).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-ink">{app.companyName}</p>
                              <p className="truncate text-xs text-muted">{app.role}</p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                            <StatusBadge status={app.status} />
                            {app.nextEvent ? (
                              <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                                <Clock3 className="size-3.5" aria-hidden />
                                {fmtDateTime(app.nextEvent.startsAt, tz, "dd MMM · h:mm a")}
                              </span>
                            ) : app.attentionReason ? (
                              <span className="inline-flex items-center gap-1.5 text-xs text-amber">
                                <CircleAlert className="size-3.5" aria-hidden /> {app.attentionReason}
                              </span>
                            ) : null}
                          </div>
                        </Link>
                      </li>
                    ))}
                </ul>
              </section>
            </div>

            <div className="space-y-5">
              {/* Today */}
              <section className="card overflow-hidden" aria-labelledby="today-heading">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <h2 id="today-heading" className="text-[15px] font-bold text-ink">Today</h2>
                  <span className="text-xs font-semibold text-muted">{fmtDate(new Date().toISOString(), tz, "dd MMM")}</span>
                </div>
                {todayEvents.length === 0 ? (
                  <div className="px-5 py-6 text-sm text-muted">
                    <p>No events left today.</p>
                    <p className="mt-1 text-xs text-faint">Next up is listed below. Enjoy the quiet.</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {todayEvents.map((event) => (
                      <li key={`${event.source}-${event.id}`}>
                        <Link href={eventHref(event, "overview")} className="flex items-start gap-3 px-5 py-3 transition-colors hover:bg-panel-2">
                          <div className="w-14 shrink-0 pt-0.5 font-mono text-xs font-semibold text-accent">{event.allDay ? "All day" : fmtTime(event.startsAt, tz)}</div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge tone={EVENT_TONE[event.type] ?? "neutral"}>{event.type}</Badge>
                              {event.status === "completed" ? <Badge tone="green">Done</Badge> : null}
                              {event.status === "missed" ? <Badge tone="red">Missed</Badge> : null}
                            </div>
                            <p className="mt-1.5 truncate text-sm font-semibold text-ink">{event.title}</p>
                            <p className="truncate text-xs text-muted">{event.companyName} · {event.role}</p>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Next up */}
              <section className="card overflow-hidden" aria-labelledby="next-heading">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <h2 id="next-heading" className="text-[15px] font-bold text-ink">Next 7 days</h2>
                  <Link href="/calendar" className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent hover:underline">
                    Calendar <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </div>
                {nextUp.length === 0 ? (
                  <div className="px-5 py-6 text-sm text-muted">
                    Nothing scheduled in the next week. A good time to follow up or map upcoming rounds.
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {nextUp.slice(0, 8).map((event) => (
                      <li key={`${event.source}-${event.id}`}>
                        <Link href={eventHref(event, "overview")} className="group flex items-start gap-3 px-5 py-3 transition-colors hover:bg-panel-2">
                          <div className="w-14 shrink-0 rounded-lg border border-line bg-panel-2 px-1 py-1 text-center">
                            <p className="text-[10px] font-bold tracking-wider text-faint uppercase">{fmtDate(event.startsAt, tz, "MMM")}</p>
                            <p className="text-base leading-none font-extrabold text-ink">{fmtDate(event.startsAt, tz, "dd")}</p>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge tone={EVENT_TONE[event.type] ?? "neutral"}>{event.type}</Badge>
                              <span className="text-[11.5px] font-medium text-muted">{event.allDay ? "All day" : fmtTime(event.startsAt, tz)}</span>
                            </div>
                            <p className="mt-1.5 truncate text-sm font-semibold text-ink">{event.title}</p>
                            <p className="truncate text-xs text-muted">{event.companyName} · {event.role}</p>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Recent changes */}
              <section className="card overflow-hidden" aria-labelledby="recent-heading">
                <div className="border-b border-line px-5 py-4">
                  <h2 id="recent-heading" className="text-[15px] font-bold text-ink">Recent changes</h2>
                </div>
                {data.recentChanges.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-muted">Changes to your applications will appear here.</p>
                ) : (
                  <ul className="space-y-3.5 px-5 py-4">
                    {data.recentChanges.slice(0, 8).map((item) => (
                      <li key={item.id} className="flex gap-3">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] leading-snug text-ink/90">
                            {item.applicationId ? (
                              <Link href={`/applications/${item.applicationId}?tab=activity`} className="hover:text-accent">
                                {item.message}
                              </Link>
                            ) : (
                              item.message
                            )}
                          </p>
                          <p className="mt-0.5 text-[11.5px] text-faint">
                            {item.companyName ? `${item.companyName} · ` : ""}
                            {relativeTime(item.createdAt)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
