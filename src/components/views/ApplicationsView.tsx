"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarClock,
  Download,
  FileText,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { APPLICATION_TYPES, PRIORITIES, PRIMARY_STATUSES, SELECTABLE_STATUSES } from "@/lib/constants";
import { cn, fmtDate, fmtDateTime, relativeTime } from "@/lib/format";
import type { ApplicationCard, ApplicationDetail, ApplicationListResponse, ResumeItem } from "@/lib/types";
import { Badge, EmptyState, ErrorNote, Modal, PageHeader, PageLoader, PriorityBadge, Skeleton, Spinner, StatusBadge } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";
import { ApplicationFormModal } from "@/components/ApplicationFormModal";

const SORT_OPTIONS = [
  { value: "recently_added", label: "Recently added" },
  { value: "recently_updated", label: "Recently updated" },
  { value: "deadline", label: "Deadline (soonest)" },
  { value: "next_event", label: "Next event (soonest)" },
  { value: "priority", label: "Priority" },
] as const;

function deadlineTone(app: ApplicationCard, now: number): "red" | "amber" | "muted" {
  if (app.deadlineType !== "known" || !app.deadline) return "muted";
  const ms = new Date(app.deadline).getTime();
  if (ms < now) return "red";
  if (ms - now < 3 * 86_400_000) return "amber";
  return "muted";
}

export function ApplicationsView() {
  const user = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const tz = user.timezone;

  const [data, setData] = useState<ApplicationListResponse | null>(null);
  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [priority, setPriority] = useState("all");
  const [deadline, setDeadline] = useState("all");
  const [sort, setSort] = useState("recently_added");
  const [view, setView] = useState<"cards" | "list">("cards");
  const [showFilters, setShowFilters] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ApplicationCard | null>(null);
  const [deleting, setDeleting] = useState<ApplicationCard | null>(null);
  const [archiving, setArchiving] = useState<ApplicationCard | null>(null);
  const [busy, setBusy] = useState(false);

  const initialized = useRef(false);
  const firstLoad = useRef(true);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const s = params.get("status");
    if (q) setQuery(q);
    if (s && (SELECTABLE_STATUSES as readonly string[]).includes(s)) setStatus(s);
    try {
      const stored = window.localStorage.getItem("karo:apps-view");
      if (stored === "list" || stored === "cards") setView(stored);
    } catch {
      // ignore
    }
    if (params.get("new") === "1") {
      setFormOpen(true);
      params.delete("new");
      const qs = params.toString();
      router.replace(qs ? `/applications?${qs}` : "/applications", { scroll: false });
    }
  }, [router]);

  const loadResumes = useCallback(async () => {
    try {
      const result = await api<{ resumes: ResumeItem[] }>("/api/resumes");
      setResumes(result.resumes);
    } catch {
      setResumes([]);
    }
  }, []);

  useEffect(() => {
    loadResumes();
  }, [loadResumes]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        if (firstLoad.current) setLoading(true);
        else setRefreshing(true);
        setError(null);
        try {
          const params = new URLSearchParams();
          if (query.trim()) params.set("q", query.trim());
          if (status !== "all") params.set("status", status);
          if (type !== "all") params.set("type", type);
          if (priority !== "all") params.set("priority", priority);
          if (deadline !== "all") params.set("deadline", deadline);
          if (sort !== "recently_added") params.set("sort", sort);
          const qs = params.toString();
          const result = await api<ApplicationListResponse>(`/api/applications${qs ? `?${qs}` : ""}`, { signal: controller.signal });
          setData(result);
        } catch (err) {
          if ((err as Error).name !== "AbortError") setError(errorMessage(err));
        } finally {
          firstLoad.current = false;
          setLoading(false);
          setRefreshing(false);
        }
      },
      firstLoad.current ? 0 : 250,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, status, type, priority, deadline, sort]);

  function setViewMode(next: "cards" | "list") {
    setView(next);
    try {
      window.localStorage.setItem("karo:apps-view", next);
    } catch {
      // ignore
    }
  }

  const filtersActive = query.trim() !== "" || status !== "all" || type !== "all" || priority !== "all" || deadline !== "all";
  function clearFilters() {
    setQuery("");
    setStatus("all");
    setType("all");
    setPriority("all");
    setDeadline("all");
  }

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }
  function openEdit(app: ApplicationCard) {
    setEditing(app);
    setFormOpen(true);
  }
  function onSaved(application: ApplicationDetail, created: boolean) {
    toast(created ? `${application.companyName} added to your workspace.` : `${application.companyName} updated.`);
    // Refresh from the server so counts, sorting and auto-priority stay accurate.
    refreshList();
  }
  const refreshList = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (status !== "all") params.set("status", status);
      if (type !== "all") params.set("type", type);
      if (priority !== "all") params.set("priority", priority);
      if (deadline !== "all") params.set("deadline", deadline);
      if (sort !== "recently_added") params.set("sort", sort);
      const result = await api<ApplicationListResponse>(`/api/applications${params.toString() ? `?${params}` : ""}`);
      setData(result);
    } catch {
      // Keep current data; the next filter change will retry.
    }
  }, [query, status, type, priority, deadline, sort]);

  async function confirmArchive() {
    if (!archiving) return;
    setBusy(true);
    try {
      await api(`/api/applications/${archiving.id}/archive`, { method: "POST" });
      toast(`${archiving.companyName} archived. You can restore it from Archive.`);
      setArchiving(null);
      refreshList();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/applications/${deleting.id}`, { method: "DELETE" });
      toast(`${deleting.companyName} moved to Trash. It stays recoverable for 30 days.`);
      setDeleting(null);
      refreshList();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const apps = data?.applications ?? [];
  const now = Date.now();
  const statusPills: Array<{ value: string; label: string; count: number }> = [
    { value: "all", label: "All", count: data?.counts.all ?? 0 },
    ...PRIMARY_STATUSES.map((s) => ({ value: s, label: s, count: data?.counts.byStatus[s] ?? 0 })),
  ];
  if (data && (data.counts.byStatus["On Hold"] || data.counts.byStatus["No Response"] || data.counts.byStatus["Cancelled"])) {
    for (const extra of ["On Hold", "No Response", "Cancelled"]) {
      if (status === extra) statusPills.push({ value: extra, label: extra, count: data.counts.byStatus[extra] ?? 0 });
    }
  }

  return (
    <div className="animate-rise">
      <PageHeader
        title="Applications"
        subtitle={data ? `${data.counts.all} active application${data.counts.all === 1 ? "" : "s"} in your workspace. Archived and trashed items live in the library.` : "Every role you're tracking, in one place."}
        actions={
          <>
            <a href="/api/export?format=csv" className="btn-secondary hidden sm:inline-flex" download>
              <Download className="size-4" aria-hidden /> CSV
            </a>
            <a href="/api/export?format=json" className="btn-secondary hidden md:inline-flex" download>
              <Download className="size-4" aria-hidden /> JSON
            </a>
            <button type="button" onClick={openCreate} className="btn-primary">
              <Plus className="size-4" aria-hidden /> Quick add
            </button>
          </>
        }
      />

      {/* Status pills */}
      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist" aria-label="Filter by status">
        {statusPills.map((pill) => {
          const active = status === pill.value;
          return (
            <button
              key={pill.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatus(pill.value)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
                active ? "border-accent/50 bg-accent/12 text-accent" : "border-line bg-panel text-muted hover:border-line-strong hover:text-ink",
              )}
            >
              {pill.label}
              <span className={cn("rounded-full px-1.5 py-0.5 font-mono text-[10.5px]", active ? "bg-accent/15 text-accent" : "bg-panel-2 text-faint")}>{pill.count}</span>
            </button>
          );
        })}
      </div>

      {/* Search + filters */}
      <div className="card mb-5 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-60">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="input h-10 py-2 pr-9 pl-10"
              placeholder="Search company, role, skills, notes, rounds…"
              aria-label="Search applications"
              maxLength={120}
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-faint hover:text-ink" aria-label="Clear search">
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <button type="button" onClick={() => setShowFilters((v) => !v)} className={cn("btn-secondary h-10 sm:hidden", showFilters && "border-accent/40 text-accent")} aria-expanded={showFilters}>
            <SlidersHorizontal className="size-4" aria-hidden /> Filters
          </button>
          <div className={cn("hidden items-center gap-2 sm:flex", showFilters && "max-sm:flex")}>
            <select value={type} onChange={(e) => setType(e.target.value)} className="input h-10 w-auto py-2" aria-label="Filter by type">
              <option value="all">All types</option>
              {APPLICATION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="input h-10 w-auto py-2" aria-label="Filter by priority">
              <option value="all">All priorities</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p} priority
                </option>
              ))}
            </select>
            <select value={deadline} onChange={(e) => setDeadline(e.target.value)} className="input h-10 w-auto py-2" aria-label="Filter by deadline">
              <option value="all">Any deadline</option>
              <option value="today">Due today</option>
              <option value="7d">Due in 7 days</option>
              <option value="30d">Due in 30 days</option>
              <option value="overdue">Overdue</option>
              <option value="known">Has deadline</option>
              <option value="none">No deadline</option>
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="input h-10 w-auto py-2" aria-label="Sort applications">
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="hidden items-center rounded-xl border border-line bg-panel-2 p-0.5 sm:flex" role="group" aria-label="Layout">
            <button type="button" onClick={() => setViewMode("cards")} className={cn("rounded-lg p-2 transition-colors", view === "cards" ? "bg-accent/12 text-accent" : "text-faint hover:text-ink")} aria-label="Card view" aria-pressed={view === "cards"}>
              <LayoutGrid className="size-4" aria-hidden />
            </button>
            <button type="button" onClick={() => setViewMode("list")} className={cn("rounded-lg p-2 transition-colors", view === "list" ? "bg-accent/12 text-accent" : "text-faint hover:text-ink")} aria-label="List view" aria-pressed={view === "list"}>
              <List className="size-4" aria-hidden />
            </button>
          </div>
        </div>
        {showFilters ? (
          <div className="mt-2 grid grid-cols-2 gap-2 sm:hidden">
            <select value={type} onChange={(e) => setType(e.target.value)} className="input h-10 py-2" aria-label="Filter by type">
              <option value="all">All types</option>
              {APPLICATION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="input h-10 py-2" aria-label="Filter by priority">
              <option value="all">All priorities</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p} priority
                </option>
              ))}
            </select>
            <select value={deadline} onChange={(e) => setDeadline(e.target.value)} className="input h-10 py-2" aria-label="Filter by deadline">
              <option value="all">Any deadline</option>
              <option value="today">Due today</option>
              <option value="7d">Due in 7 days</option>
              <option value="30d">Due in 30 days</option>
              <option value="overdue">Overdue</option>
              <option value="known">Has deadline</option>
              <option value="none">No deadline</option>
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="input h-10 py-2" aria-label="Sort applications">
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {filtersActive ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              {refreshing ? <Spinner className="size-3" /> : null}
              {data ? `${data.total} of ${data.counts.all} application${data.counts.all === 1 ? "" : "s"} shown` : "Loading…"}
            </span>
            <button type="button" onClick={clearFilters} className="font-semibold text-accent hover:underline">
              Clear all filters
            </button>
          </div>
        ) : null}
      </div>

      {error && !data ? <ErrorNote message={error} onRetry={() => setQuery((q) => q)} /> : null}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="card space-y-3 p-5">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-4 w-1/3" />
            </div>
          ))}
        </div>
      ) : !data || data.counts.all === 0 ? (
        <EmptyState
          icon={<BriefcaseBusiness className="size-5" aria-hidden />}
          title="No applications yet"
          description="Add the first role you're pursuing. KARO will keep its rounds, deadlines and next steps together — and tell you what needs attention."
          action={
            <button type="button" onClick={openCreate} className="btn-primary">
              <Plus className="size-4" aria-hidden /> Add your first application
            </button>
          }
        />
      ) : apps.length === 0 ? (
        <EmptyState
          icon={<Search className="size-5" aria-hidden />}
          title={query.trim() ? `No matches for “${query.trim()}”` : "Nothing matches these filters"}
          description="Try a different keyword, or loosen the filters. Search looks at companies, roles, notes, rounds, skills and links."
          action={
            <button type="button" onClick={clearFilters} className="btn-secondary">
              Clear all filters
            </button>
          }
        />
      ) : view === "cards" ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {apps.map((app) => {
            const tone = deadlineTone(app, now);
            return (
              <article key={app.id} className="card group relative flex flex-col p-5 transition-all hover:border-line-strong hover:shadow-[0_20px_50px_-30px_rgba(0,0,0,0.9)]">
                <div className="flex items-start gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-panel-2 text-[13px] font-bold text-accent" aria-hidden>
                    {app.companyName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link href={`/applications/${app.id}`} className="block focus-visible:outline-none">
                      <h3 className="truncate text-[15px] font-bold text-ink group-hover:text-accent">{app.companyName}</h3>
                      <p className="mt-0.5 line-clamp-1 text-[13px] text-muted">{app.role}</p>
                    </Link>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                    <button type="button" onClick={() => openEdit(app)} className="btn-icon size-8" aria-label={`Edit ${app.companyName}`} title="Edit">
                      <Pencil className="size-3.5" aria-hidden />
                    </button>
                    <button type="button" onClick={() => setArchiving(app)} className="btn-icon size-8" aria-label={`Archive ${app.companyName}`} title="Archive">
                      <Archive className="size-3.5" aria-hidden />
                    </button>
                    <button type="button" onClick={() => setDeleting(app)} className="btn-icon size-8 hover:border-red/40 hover:text-red" aria-label={`Move ${app.companyName} to trash`} title="Move to trash">
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={app.status} />
                  <PriorityBadge priority={app.priority} />
                  {app.offerEffectiveStatus ? <Badge tone={app.offerEffectiveStatus === "Pending" ? "amber" : app.offerEffectiveStatus === "Accepted" ? "green" : "muted"}>Offer: {app.offerEffectiveStatus}</Badge> : null}
                </div>

                <div className="mt-4 space-y-2 text-[13px]">
                  {app.nextEvent ? (
                    <div className="flex items-center gap-2 text-ink/90">
                      <CalendarClock className="size-3.5 shrink-0 text-accent" aria-hidden />
                      <span className="truncate">
                        {app.nextEvent.title} · <span className="text-muted">{fmtDateTime(app.nextEvent.startsAt, tz, "dd MMM · h:mm a")}</span>
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-muted">
                      <CalendarClock className="size-3.5 shrink-0 text-faint" aria-hidden />
                      <span>No upcoming event</span>
                    </div>
                  )}
                  {app.deadlineType === "known" && app.deadline ? (
                    <div className={cn("flex items-center gap-2", tone === "red" ? "text-red" : tone === "amber" ? "text-amber" : "text-muted")}>
                      <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden />
                      <span className="truncate">
                        {tone === "red" ? "Deadline passed · " : "Deadline · "}
                        {fmtDateTime(app.deadline, tz, "dd MMM yyyy · h:mm a")}
                      </span>
                    </div>
                  ) : null}
                  {app.attentionReason ? (
                    <div className="flex items-start gap-2 text-amber">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber" aria-hidden />
                      <span className="line-clamp-2">{app.attentionReason}</span>
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-3.5 text-xs text-muted">
                  {app.totalRounds > 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-ink">{app.completedRounds}/{app.totalRounds}</span> rounds
                    </span>
                  ) : (
                    <span className="text-faint">No rounds mapped</span>
                  )}
                  {app.resumeSnapshot ? (
                    <span className="inline-flex min-w-0 items-center gap-1.5" title={app.resumeSnapshot.fileName ?? undefined}>
                      <FileText className="size-3.5 shrink-0" aria-hidden />
                      <span className="truncate">{app.resumeSnapshot.name}{app.resumeSnapshot.version ? ` ${app.resumeSnapshot.version}` : ""}</span>
                    </span>
                  ) : null}
                  <span className="ml-auto inline-flex items-center gap-1 text-faint">
                    <span className="size-1.5 rounded-full bg-faint" aria-hidden title={`Auto priority: ${app.autoPriority.level} — ${app.autoPriority.reason}`} />
                    {relativeTime(app.lastActivityAt)}
                  </span>
                </div>

                <Link href={`/applications/${app.id}`} className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-panel-2 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-accent/40 hover:text-accent">
                  Open workspace <ArrowUpRight className="size-3.5" aria-hidden />
                </Link>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-4 border-b border-line bg-panel-2/50 px-5 py-2.5 text-[11px] font-bold tracking-[0.12em] text-faint uppercase lg:grid">
            <span>Company & role</span>
            <span>Status & priority</span>
            <span>Next up</span>
            <span className="sr-only">Actions</span>
          </div>
          <ul className="divide-y divide-line">
            {apps.map((app) => {
              const tone = deadlineTone(app, now);
              return (
                <li key={app.id} className="group grid gap-3 px-5 py-4 transition-colors hover:bg-panel-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-center lg:gap-4">
                  <Link href={`/applications/${app.id}`} className="flex min-w-0 items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line bg-panel-2 text-[12px] font-bold text-accent" aria-hidden>
                      {app.companyName.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-ink group-hover:text-accent">{app.companyName}</span>
                      <span className="block truncate text-xs text-muted">{app.role}</span>
                    </span>
                  </Link>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={app.status} />
                    <PriorityBadge priority={app.priority} />
                  </div>
                  <div className="min-w-0 text-xs text-muted">
                    {app.nextEvent ? (
                      <span className="block truncate text-ink/90">
                        {app.nextEvent.title} · {fmtDateTime(app.nextEvent.startsAt, tz, "dd MMM · h:mm a")}
                      </span>
                    ) : (
                      <span className="block text-faint">No upcoming event</span>
                    )}
                    {app.deadlineType === "known" && app.deadline ? (
                      <span className={cn("mt-0.5 block truncate", tone === "red" ? "text-red" : tone === "amber" ? "text-amber" : "text-muted")}>
                        Deadline · {fmtDateTime(app.deadline, tz, "dd MMM yyyy · h:mm a")}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-end gap-1">
                    <button type="button" onClick={() => openEdit(app)} className="btn-icon size-8" aria-label={`Edit ${app.companyName}`} title="Edit">
                      <Pencil className="size-3.5" aria-hidden />
                    </button>
                    <button type="button" onClick={() => setArchiving(app)} className="btn-icon size-8" aria-label={`Archive ${app.companyName}`} title="Archive">
                      <Archive className="size-3.5" aria-hidden />
                    </button>
                    <button type="button" onClick={() => setDeleting(app)} className="btn-icon size-8 hover:border-red/40 hover:text-red" aria-label={`Move ${app.companyName} to trash`} title="Move to trash">
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <ApplicationFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        tz={tz}
        resumes={resumes}
        initial={editing}
        defaultStatus={status !== "all" && (SELECTABLE_STATUSES as readonly string[]).includes(status) ? status : "Saved"}
        onSaved={onSaved}
      />

      <Modal
        open={Boolean(archiving)}
        onClose={() => !busy && setArchiving(null)}
        title={`Archive ${archiving?.companyName ?? "application"}?`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setArchiving(null)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={confirmArchive} disabled={busy}>
              {busy ? <Spinner /> : <Archive className="size-4" aria-hidden />} Archive
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          Archiving hides this application from your active list and dashboard. Its rounds, notes and documents are kept, and you can unarchive it any time from the Archive page.
        </p>
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => !busy && setDeleting(null)}
        title={`Move ${deleting?.companyName ?? "application"} to Trash?`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setDeleting(null)} disabled={busy}>
              Keep it
            </button>
            <button type="button" className="btn-danger" onClick={confirmDelete} disabled={busy}>
              {busy ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Move to Trash
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          The application moves to Trash and disappears from your active workspace. You can restore it within 30 days — after that it&apos;s permanently deleted. Notes and activity are preserved for the whole 30 days.
        </p>
      </Modal>
    </div>
  );
}
