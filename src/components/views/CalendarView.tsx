"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, List, Pencil, Plus, Rows3 } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { cn, fmtDate, fmtDateTime, fmtTime } from "@/lib/format";
import type { ApplicationCard, CalendarData, EventItem } from "@/lib/types";
import { Badge, ErrorNote, PageHeader, PageLoader, Segmented, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";
import { EventFormModal } from "@/components/EventFormModal";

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
  Other: "neutral",
};

const DOT: Record<string, string> = {
  Interview: "bg-violet",
  Technical: "bg-violet",
  HR: "bg-violet",
  Managerial: "bg-violet",
  OA: "bg-blue",
  Assessment: "bg-blue",
  Assignment: "bg-amber",
  GD: "bg-amber",
  Hackathon: "bg-amber",
  Deadline: "bg-red",
  "Offer deadline": "bg-green",
  Other: "bg-muted",
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function addDays(key: string, days: number): string {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function weekdayIndexMondayFirst(key: string): number {
  return (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7;
}

function monthKey(year: number, month: number, day = 1): string {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

function eventHref(event: EventItem): string {
  return event.source === "event"
    ? `/applications/${event.applicationId}?tab=${event.roundId ? "timeline" : "timeline"}`
    : `/applications/${event.applicationId}?tab=${event.source === "offer_deadline" ? "offer" : "overview"}`;
}

export function CalendarView() {
  const user = useUser();
  const { toast } = useToast();
  const tz = user.timezone;
  const now = useMemo(() => new Date(), []);
  const todayKey = fmtDate(now.toISOString(), tz, "yyyy-MM-dd");

  const [view, setView] = useState<"month" | "agenda">("month");
  const [cursor, setCursor] = useState(() => ({ year: Number(todayKey.slice(0, 4)), month: Number(todayKey.slice(5, 7)) - 1 }));
  const [selectedDay, setSelectedDay] = useState(todayKey);
  const [data, setData] = useState<CalendarData | null>(null);
  const [agenda, setAgenda] = useState<CalendarData | null>(null);
  const [apps, setApps] = useState<Array<{ id: string; companyName: string; role: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [eventModal, setEventModal] = useState<{ open: boolean; event: EventItem | null }>({ open: false, event: null });

  const gridStart = useMemo(() => {
    const first = monthKey(cursor.year, cursor.month);
    return addDays(first, -weekdayIndexMondayFirst(first));
  }, [cursor]);
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart]);

  const loadRange = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const start = new Date(`${gridStart}T00:00:00`).toISOString();
      const result = await api<CalendarData>(`/api/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(new Date(`${addDays(gridStart, 42)}T00:00:00`).toISOString())}`);
      setData(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [gridStart]);

  useEffect(() => {
    if (view === "month") loadRange();
  }, [view, loadRange]);

  const loadAgenda = useCallback(async () => {
    setError(null);
    try {
      const start = new Date(`${todayKey}T00:00:00`).toISOString();
      const endDate = new Date(`${addDays(todayKey, 46)}T00:00:00`).toISOString();
      const result = await api<CalendarData>(`/api/calendar?start=${encodeURIComponent(start)}&end=${encodeURIComponent(endDate)}`);
      setAgenda(result);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [todayKey]);

  useEffect(() => {
    if (view === "agenda") loadAgenda();
  }, [view, loadAgenda]);

  useEffect(() => {
    api<{ applications: ApplicationCard[] }>("/api/applications")
      .then((res) => setApps(res.applications.map((a) => ({ id: a.id, companyName: a.companyName, role: a.role }))))
      .catch(() => setApps([]));
  }, []);

  const refresh = useCallback(async () => {
    if (view === "month") await loadRange();
    else await loadAgenda();
  }, [view, loadRange, loadAgenda]);

  const byDay = useMemo(() => {
    const map = new Map<string, EventItem[]>();
    for (const event of data?.events ?? []) {
      const key = fmtDate(event.startsAt, tz, "yyyy-MM-dd");
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    }
    return map;
  }, [data, tz]);

  const agendaGroups = useMemo(() => {
    const map = new Map<string, EventItem[]>();
    for (const event of agenda?.events ?? []) {
      const key = fmtDate(event.startsAt, tz, "yyyy-MM-dd");
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [agenda, tz]);

  function moveMonth(delta: number) {
    setCursor((prev) => {
      const next = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() };
    });
  }

  function goToday() {
    setCursor({ year: Number(todayKey.slice(0, 4)), month: Number(todayKey.slice(5, 7)) - 1 });
    setSelectedDay(todayKey);
  }

  const monthLabel = new Date(Date.UTC(cursor.year, cursor.month, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const selectedEvents = (byDay.get(selectedDay) ?? []).sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());

  return (
    <div className="animate-rise">
      <PageHeader
        title="Calendar"
        subtitle="Every dated commitment in your recruitment life, in your timezone. Deadlines appear automatically from your applications and offers."
        actions={
          <>
            <Link href="/applications" className="btn-secondary hidden sm:inline-flex">
              <Rows3 className="size-4" aria-hidden /> Applications
            </Link>
            <button type="button" onClick={() => setEventModal({ open: true, event: null })} className="btn-primary">
              <Plus className="size-4" aria-hidden /> Add event
            </button>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => moveMonth(-1)} className="btn-icon" aria-label="Previous month" disabled={view === "agenda"}>
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={() => moveMonth(1)} className="btn-icon" aria-label="Next month" disabled={view === "agenda"}>
            <ChevronRight className="size-4" aria-hidden />
          </button>
          <h2 className="min-w-40 px-1 text-lg font-extrabold tracking-tight text-ink">{view === "month" ? monthLabel : "Upcoming · next 45 days"}</h2>
          <button type="button" onClick={goToday} className="btn-secondary btn-sm">
            Today
          </button>
        </div>
        <Segmented
          value={view}
          onChange={(next) => setView(next)}
          options={[
            { value: "month", label: "Month" },
            { value: "agenda", label: "Agenda" },
          ]}
        />
      </div>

      {error ? <ErrorNote message={error} onRetry={refresh} /> : null}

      {view === "month" ? (
        <>
          {loading && !data ? (
            <PageLoader label="Loading calendar…" />
          ) : (
            <div className="card overflow-hidden">
              <div className="grid grid-cols-7 border-b border-line bg-panel-2/50 text-center text-[11px] font-bold tracking-[0.1em] text-faint uppercase">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
                  <div key={day} className="py-2.5">
                    <span className="hidden sm:inline">{day}</span>
                    <span className="sm:hidden">{day[0]}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {days.map((key) => {
                  const inMonth = Number(key.slice(5, 7)) - 1 === cursor.month;
                  const isToday = key === todayKey;
                  const isSelected = key === selectedDay;
                  const list = byDay.get(key) ?? [];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedDay(key)}
                      aria-label={`${fmtDate(`${key}T12:00:00Z`, "UTC", "EEEE dd MMMM yyyy")}${list.length ? `, ${list.length} event${list.length === 1 ? "" : "s"}` : ""}`}
                      aria-pressed={isSelected}
                      className={cn(
                        "relative min-h-[74px] border-r border-b border-line p-1.5 text-left align-top transition-colors last:border-r-0 sm:min-h-[108px] sm:p-2",
                        !inMonth && "bg-bg-soft/50",
                        isSelected ? "bg-accent/6 ring-1 ring-inset ring-accent/45" : "hover:bg-panel-2/60",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex size-6 items-center justify-center rounded-full text-[12px] font-bold sm:text-[13px]",
                          isToday ? "bg-accent text-accent-ink" : inMonth ? "text-ink" : "text-faint",
                        )}
                      >
                        {Number(key.slice(8, 10))}
                      </span>
                      {list.length > 0 ? (
                        <>
                          <span className="mt-1 hidden flex-col gap-1 sm:flex">
                            {list.slice(0, 3).map((event) => (
                              <span key={`${event.source}-${event.id}`} className={cn("block truncate rounded-md border border-line bg-panel-2 px-1.5 py-0.5 text-[11px] leading-tight", event.status === "cancelled" && "opacity-50 line-through")}>
                                <span className={cn("mr-1 inline-block size-1.5 rounded-full align-middle", DOT[event.type] ?? "bg-muted")} aria-hidden />
                                <span className="font-semibold text-ink">{event.allDay ? "" : `${fmtTime(event.startsAt, tz)} `}</span>
                                <span className="text-muted">{event.source === "deadline" ? `${event.companyName} deadline` : event.source === "offer_deadline" ? `${event.companyName} offer` : event.title}</span>
                              </span>
                            ))}
                            {list.length > 3 ? <span className="px-1 text-[10.5px] font-semibold text-faint">+{list.length - 3} more</span> : null}
                          </span>
                          <span className="mt-1 flex items-center gap-1 sm:hidden">
                            {list.slice(0, 3).map((event) => (
                              <span key={`${event.source}-${event.id}`} className={cn("size-1.5 rounded-full", DOT[event.type] ?? "bg-muted")} aria-hidden />
                            ))}
                            {list.length > 3 ? <span className="text-[10px] font-bold text-faint">+{list.length - 3}</span> : null}
                          </span>
                        </>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Selected day */}
          <section className="card mt-5 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-ink">{fmtDate(`${selectedDay}T12:00:00Z`, "UTC", "EEEE, dd MMMM yyyy")}</h3>
                <p className="mt-0.5 text-xs text-muted">{selectedEvents.length === 0 ? "Nothing scheduled on this day." : `${selectedEvents.length} item${selectedEvents.length === 1 ? "" : "s"} scheduled`}</p>
              </div>
              <button type="button" onClick={() => setEventModal({ open: true, event: null })} className="btn-secondary btn-sm">
                <Plus className="size-3.5" aria-hidden /> Add event on this day
              </button>
            </div>
            {selectedEvents.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">A quiet day. Pick another date, or add an interview, assignment or follow-up.</p>
            ) : (
              <ul className="divide-y divide-line">
                {selectedEvents.map((event) => (
                  <EventRow key={`${event.source}-${event.id}`} event={event} tz={tz} onEdit={() => setEventModal({ open: true, event })} />
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <div className="space-y-5">
          {!agenda ? (
            <PageLoader label="Loading upcoming events…" />
          ) : agendaGroups.length === 0 ? (
            <div className="card px-5 py-10 text-center">
              <CalendarDays className="mx-auto size-6 text-accent" aria-hidden />
              <h3 className="mt-3 text-base font-bold text-ink">Nothing on the calendar yet</h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-muted">Add a round with a date, or a standalone event. Application and offer deadlines show up here automatically.</p>
              <button type="button" onClick={() => setEventModal({ open: true, event: null })} className="btn-primary mt-5">
                <Plus className="size-4" aria-hidden /> Add your first event
              </button>
            </div>
          ) : (
            agendaGroups.map(([key, list]) => (
              <section key={key} className="card overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
                  <h3 className="text-sm font-bold text-ink">
                    {fmtDate(`${key}T12:00:00Z`, "UTC", "EEEE, dd MMM")}
                    {key === todayKey ? <span className="ml-2 rounded-md bg-accent/15 px-1.5 py-0.5 text-[10.5px] font-bold text-accent">TODAY</span> : null}
                  </h3>
                  <span className="text-xs text-faint">{list.length} item{list.length === 1 ? "" : "s"}</span>
                </div>
                <ul className="divide-y divide-line">
                  {list.map((event) => (
                    <EventRow key={`${event.source}-${event.id}`} event={event} tz={tz} onEdit={() => setEventModal({ open: true, event })} />
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      )}

      <EventFormModal
        open={eventModal.open}
        onClose={() => setEventModal({ open: false, event: null })}
        tz={tz}
        event={eventModal.event}
        applications={apps}
        defaultDate={selectedDay}
        onSaved={async (message) => {
          toast(message);
          await refresh();
        }}
        onDeleted={() => refresh()}
      />
    </div>
  );
}

function EventRow({ event, tz, onEdit }: { event: EventItem; tz: string; onEdit: () => void }) {
  const editable = event.source === "event";
  return (
    <li className="flex flex-col gap-2.5 px-5 py-3.5 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[event.type] ?? "bg-muted")} aria-hidden />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={EVENT_TONE[event.type] ?? "neutral"}>{event.type}</Badge>
            <p className={cn("text-sm font-bold text-ink", event.status === "cancelled" && "line-through opacity-60")}>{event.source === "deadline" ? `${event.companyName} — application deadline` : event.source === "offer_deadline" ? `${event.companyName} — offer acceptance deadline` : event.title}</p>
            {event.status !== "scheduled" ? (
              <Badge tone={event.status === "completed" ? "green" : event.status === "missed" ? "red" : "amber"}>{event.status}</Badge>
            ) : null}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            <span className="inline-flex items-center gap-1.5 font-medium text-ink/90">
              <Clock3 className="size-3.5 text-accent" aria-hidden />
              {fmtDateTime(event.startsAt, tz, "dd MMM yyyy · h:mm a")}
              {event.durationMinutes ? ` · ${event.durationMinutes} min` : ""}
            </span>
            {event.companyName && event.source === "event" ? <span>· {event.companyName} — {event.role}</span> : null}
            {event.location ? <span>· {event.location}</span> : null}
          </p>
          {event.roundName && event.source === "event" ? <p className="mt-0.5 text-xs text-faint">Round: {event.roundName}</p> : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 self-start">
        <Link href={eventHref(event)} className="btn-ghost btn-sm">
          Open application
        </Link>
        {editable ? (
          <button type="button" onClick={onEdit} className="btn-secondary btn-sm">
            <Pencil className="size-3.5" aria-hidden /> Edit / reschedule
          </button>
        ) : null}
      </div>
    </li>
  );
}
