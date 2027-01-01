"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CircleAlert,
  Clock3,
  ExternalLink,
  FileSearch,
  FileText,
  History,
  LayoutDashboard,
  ListTree,
  NotebookPen,
  Paperclip,
  Pencil,
  Plus,
  Save,
  Trash2,
  Trophy,
  UserRound,
} from "lucide-react";
import { ApiClientError, api, errorMessage } from "@/lib/client";
import { SELECTABLE_STATUSES } from "@/lib/constants";
import { cn, fmtDate, fmtDateTime, relativeTime } from "@/lib/format";
import type { ApplicationDetail, ApplicationDetail as Detail, ResumeItem } from "@/lib/types";
import { Badge, EmptyState, ErrorNote, Field, Modal, PageLoader, PriorityBadge, Spinner, StatusBadge } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";
import { ApplicationFormModal } from "@/components/ApplicationFormModal";
import { JdPanel } from "@/components/workspace/JdPanel";
import { DocsPanel } from "@/components/workspace/DocsPanel";
import { OfferPanel } from "@/components/workspace/OfferPanel";
import { TimelinePanel } from "@/components/workspace/TimelinePanel";

type Tab = "overview" | "timeline" | "jd" | "docs" | "offer" | "activity";
const TABS: Tab[] = ["overview", "timeline", "jd", "docs", "offer", "activity"];

function deadlineLabel(detail: Detail, tz: string): string {
  if (detail.deadlineType === "known" && detail.deadline) return fmtDateTime(detail.deadline, tz, "dd MMM yyyy · h:mm a");
  if (detail.deadlineType === "none") return "No deadline (rolling)";
  return "Not sure yet";
}

export function ApplicationWorkspace({ id }: { id: string }) {
  const user = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const tz = user.timezone;

  const [detail, setDetail] = useState<Detail | null>(null);
  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status: number } | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const tabInitialized = useRef(false);

  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [busy, setBusy] = useState<"archive" | "trash" | "status" | "priority" | null>(null);

  const [notes, setNotes] = useState("");
  const [notesDirty, setNotesDirty] = useState(false);
  const [notesSaving, setNotesSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api<{ application: Detail }>(`/api/applications/${id}`);
      setDetail(result.application);
      setError(null);
    } catch (err) {
      const status = err instanceof ApiClientError ? err.status : 0;
      if (!detail) setError({ message: errorMessage(err), status });
      else toast(errorMessage(err), "error");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    load();
    api<{ resumes: ResumeItem[] }>("/api/resumes")
      .then((res) => setResumes(res.resumes))
      .catch(() => setResumes([]));
  }, [load]);

  useEffect(() => {
    if (tabInitialized.current) return;
    tabInitialized.current = true;
    const value = new URLSearchParams(window.location.search).get("tab");
    if (value && (TABS as string[]).includes(value)) setTab(value as Tab);
  }, []);

  useEffect(() => {
    if (!detail || notesDirty) return;
    setNotes(detail.notes);
  }, [detail, notesDirty]);

  function selectTab(next: Tab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
  }

  const onChanged = useCallback(async () => {
    await load();
  }, [load]);

  async function patchDetails(fields: Record<string, unknown>, message: string, kind: "status" | "priority") {
    setBusy(kind);
    try {
      const result = await api<{ application: Detail }>(`/api/applications/${id}`, { method: "PATCH", body: fields });
      setDetail(result.application);
      toast(message);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  }

  async function saveNotes() {
    setNotesSaving(true);
    try {
      await api(`/api/applications/${id}/notes`, { method: "PUT", body: { notes } });
      setNotesDirty(false);
      toast("Notes saved.");
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setNotesSaving(false);
    }
  }

  async function confirmArchive() {
    setBusy("archive");
    try {
      await api(`/api/applications/${id}/archive`, { method: "POST" });
      toast(`${detail?.companyName} archived. Find it any time under Archive.`);
      router.push("/applications");
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(null);
    }
  }

  async function confirmTrash() {
    setBusy("trash");
    try {
      await api(`/api/applications/${id}`, { method: "DELETE" });
      toast(`${detail?.companyName} moved to Trash. It stays recoverable for 30 days.`);
      router.push("/applications");
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(null);
    }
  }

  const activityGroups = useMemo(() => {
    if (!detail) return [];
    const groups: Array<{ key: string; label: string; items: Detail["activities"] }> = [];
    for (const item of detail.activities) {
      const key = fmtDate(item.createdAt, tz, "yyyy-MM-dd");
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.items.push(item);
      else groups.push({ key, label: fmtDate(item.createdAt, tz, "EEEE, dd MMM yyyy"), items: [item] });
    }
    return groups;
  }, [detail, tz]);

  if (loading) return <PageLoader label="Opening application…" />;

  if (error && !detail) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <EmptyState
          icon={<FileSearch className="size-5" aria-hidden />}
          title={error.status === 404 ? "Application not found" : "Couldn't open this application"}
          description={error.status === 404 ? "It may have been permanently deleted, or it belongs to another account. Archived and trashed applications are available from the library pages." : error.message}
          action={
            <Link href="/applications" className="btn-primary">
              <ArrowLeft className="size-4" aria-hidden /> Back to applications
            </Link>
          }
        />
      </div>
    );
  }

  if (!detail) return null;

  const tabs: Array<{ id: Tab; label: string; icon: typeof LayoutDashboard; count?: number; dot?: boolean }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "timeline", label: "Timeline", icon: ListTree, count: detail.rounds.length },
    { id: "jd", label: "Job description", icon: FileSearch, dot: detail.jd.exists },
    { id: "docs", label: "Docs & links", icon: Paperclip, count: detail.documents.length + detail.links.length },
    { id: "offer", label: "Offer", icon: Trophy, dot: Boolean(detail.offer) },
    { id: "activity", label: "Activity", icon: History },
  ];

  const auto = detail.autoPriority;

  return (
    <div className="animate-rise">
      <Link href="/applications" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted transition-colors hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> All applications
      </Link>

      {/* Header */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex size-13 shrink-0 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-base font-extrabold text-accent" aria-hidden>
            {detail.companyName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-balance text-2xl leading-tight font-extrabold tracking-tight text-ink sm:text-[28px]">{detail.companyName}</h1>
              <StatusBadge status={detail.status} />
              <PriorityBadge priority={detail.priority} />
            </div>
            <p className="mt-1 text-[15px] font-medium text-muted">{detail.role}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <span>{detail.applicationType}</span>
              {detail.location ? <span>· {detail.location}</span> : null}
              {detail.workMode !== "Unspecified" ? <span>· {detail.workMode}</span> : null}
              {detail.salary ? <span>· {detail.salary}</span> : null}
              {detail.dateApplied ? <span>· Applied {fmtDate(`${detail.dateApplied}T12:00:00Z`, "UTC", "dd MMM yyyy")}</span> : null}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button type="button" onClick={() => setEditOpen(true)} className="btn-secondary btn-sm">
            <Pencil className="size-3.5" aria-hidden /> Edit details
          </button>
          <button type="button" onClick={() => setArchiveOpen(true)} className="btn-secondary btn-sm">
            <Archive className="size-3.5" aria-hidden /> Archive
          </button>
          <button type="button" onClick={() => setTrashOpen(true)} className="btn-danger btn-sm">
            <Trash2 className="size-3.5" aria-hidden /> Trash
          </button>
        </div>
      </div>

      {detail.needsAttention && detail.attentionReason ? (
        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber/25 bg-amber/8 px-4 py-3 text-sm text-amber" role="status">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p className="leading-relaxed">
            <span className="font-semibold">Needs attention:</span> {detail.attentionReason}
          </p>
        </div>
      ) : null}

      {/* Quick status / priority controls */}
      <div className="card mt-5 flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="flex items-center gap-2">
          <label htmlFor="quick-status" className="text-xs font-semibold text-muted">
            Status
          </label>
          <select
            id="quick-status"
            className="input h-9 w-auto py-1.5 text-[13px]"
            value={detail.status}
            disabled={busy !== null}
            onChange={(e) => {
              if (e.target.value !== detail.status) patchDetails({ status: e.target.value }, `Status changed to ${e.target.value}.`, "status");
            }}
          >
            {SELECTABLE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="quick-priority" className="text-xs font-semibold text-muted">
            Priority
          </label>
          <select
            id="quick-priority"
            className="input h-9 w-auto py-1.5 text-[13px]"
            value={detail.priority}
            disabled={busy !== null}
            onChange={(e) => {
              if (e.target.value !== detail.priority) patchDetails({ priority: e.target.value }, `Priority set to ${e.target.value}.`, "priority");
            }}
          >
            {(["High", "Medium", "Low"] as const).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
        <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-relaxed text-muted sm:justify-end">
          <span className="inline-flex items-center gap-1.5">
            <span className={cn("size-1.5 rounded-full", auto.level === "High" ? "bg-red" : auto.level === "Medium" ? "bg-amber" : "bg-faint")} aria-hidden />
            Auto priority: <span className="font-semibold text-ink">{auto.level}</span> — {auto.reason}
          </span>
          {detail.priority !== auto.level ? (
            <button
              type="button"
              className="font-semibold text-accent hover:underline"
              disabled={busy !== null}
              onClick={() => patchDetails({ priority: auto.level }, `Priority set to auto recommendation (${auto.level}).`, "priority")}
            >
              Use {auto.level}
            </button>
          ) : null}
        </p>
      </div>

      {/* Tabs */}
      <div className="no-scrollbar -mx-4 mt-6 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0" role="tablist" aria-label="Application sections">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectTab(t.id)}
              className={cn(
                "relative flex shrink-0 items-center gap-2 px-3.5 py-2.5 text-[13.5px] font-semibold transition-colors sm:px-4",
                active ? "text-accent" : "text-muted hover:text-ink",
              )}
            >
              <t.icon className="size-4" aria-hidden />
              {t.label}
              {typeof t.count === "number" && t.count > 0 ? (
                <span className={cn("rounded-md px-1.5 py-0.5 font-mono text-[10.5px]", active ? "bg-accent/15 text-accent" : "bg-panel-2 text-faint")}>{t.count}</span>
              ) : null}
              {t.dot ? <span className="size-1.5 rounded-full bg-accent" aria-hidden /> : null}
              {active ? <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" aria-hidden /> : null}
            </button>
          );
        })}
      </div>

      <div className="mt-6" role="tabpanel">
        {tab === "overview" ? (
          <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
            <div className="space-y-5">
              {/* Next up */}
              <section className="card overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <h2 className="flex items-center gap-2 text-base font-bold text-ink">
                    <CalendarClock className="size-[18px] text-accent" aria-hidden /> Next up
                  </h2>
                  <button type="button" onClick={() => selectTab("timeline")} className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent hover:underline">
                    Timeline <ArrowUpRight className="size-3.5" aria-hidden />
                  </button>
                </div>
                {detail.nextEvent ? (
                  <div className="flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="accent">{detail.nextEvent.type}</Badge>
                        <Badge tone="muted">{detail.nextEvent.source === "event" ? "Scheduled" : detail.nextEvent.source === "deadline" ? "Application deadline" : "Offer deadline"}</Badge>
                      </div>
                      <p className="mt-2 text-lg font-bold text-ink">{detail.nextEvent.title}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted">
                        <Clock3 className="size-4 text-accent" aria-hidden />
                        {fmtDateTime(detail.nextEvent.startsAt, tz, "EEEE, dd MMM yyyy · h:mm a")}
                        <span className="text-accent">· {relativeTime(detail.nextEvent.startsAt)}</span>
                      </p>
                    </div>
                    <button type="button" onClick={() => selectTab("timeline")} className="btn-secondary btn-sm shrink-0 self-start sm:self-center">
                      View timeline
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-start gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm leading-relaxed text-muted">Nothing is scheduled right now. Add the next round or event when you know its date — KARO won&apos;t invent one.</p>
                    <button type="button" onClick={() => selectTab("timeline")} className="btn-secondary btn-sm shrink-0">
                      <Plus className="size-3.5" aria-hidden /> Add a round or event
                    </button>
                  </div>
                )}
                {detail.overdueEventCount > 0 ? (
                  <div className="flex items-center gap-2 border-t border-amber/20 bg-amber/6 px-5 py-2.5 text-xs text-amber">
                    <CircleAlert className="size-3.5 shrink-0" aria-hidden />
                    {detail.overdueEventCount} past event{detail.overdueEventCount === 1 ? " is" : "s are"} still marked as scheduled. Open the timeline to mark {detail.overdueEventCount === 1 ? "it" : "them"} completed or missed.
                  </div>
                ) : null}
              </section>

              {/* Details */}
              <section className="card overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <h2 className="text-base font-bold text-ink">Application details</h2>
                  <button type="button" onClick={() => setEditOpen(true)} className="btn-ghost btn-sm">
                    <Pencil className="size-3.5" aria-hidden /> Edit
                  </button>
                </div>
                <dl className="grid gap-x-6 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
                  {(
                    [
                      ["Deadline", deadlineLabel(detail, tz)],
                      ["Date applied", detail.dateApplied ? fmtDate(`${detail.dateApplied}T12:00:00Z`, "UTC", "dd MMM yyyy") : "—"],
                      ["Application type", detail.applicationType],
                      ["Source", `${detail.sourceType}${detail.sourceDetail ? ` · ${detail.sourceDetail}` : ""}`],
                      ["Location", detail.location || "—"],
                      ["Work mode", detail.workMode === "Unspecified" ? "—" : detail.workMode],
                      ["Compensation", detail.salary || "—"],
                      ["Referral", detail.referral || "—"],
                      ["Resume used", detail.resumeSnapshot ? `${detail.resumeSnapshot.name}${detail.resumeSnapshot.version ? ` · ${detail.resumeSnapshot.version}` : ""}` : "Not linked"],
                    ] as Array<[string, string]>
                  ).map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-[10.5px] font-bold tracking-[0.12em] text-faint uppercase">{label}</dt>
                      <dd className="mt-1 text-sm font-semibold break-words text-ink/90">{value}</dd>
                    </div>
                  ))}
                  <div className="min-w-0">
                    <dt className="text-[10.5px] font-bold tracking-[0.12em] text-faint uppercase">Contact</dt>
                    <dd className="mt-1 text-sm font-semibold break-words text-ink/90">
                      {detail.contactPerson || "—"}
                      {detail.contactEmail ? (
                        <>
                          <br />
                          <a href={`mailto:${detail.contactEmail}`} className="link font-medium break-all">
                            {detail.contactEmail}
                          </a>
                        </>
                      ) : null}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10.5px] font-bold tracking-[0.12em] text-faint uppercase">Job posting</dt>
                    <dd className="mt-1 text-sm font-semibold break-words text-ink/90">
                      {detail.jobDescriptionUrl ? (
                        <a href={detail.jobDescriptionUrl} target="_blank" rel="noopener noreferrer nofollow" className="link inline-flex items-center gap-1 break-all">
                          Open posting <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                        </a>
                      ) : (
                        "—"
                      )}
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-panel-2/40 px-5 py-3 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <UserRound className="size-3.5" aria-hidden /> Added {fmtDate(detail.createdAt, tz, "dd MMM yyyy")}
                  </span>
                  <span>Last activity {relativeTime(detail.lastActivityAt)}</span>
                  {detail.totalRounds > 0 ? (
                    <span>
                      Rounds: <span className="font-semibold text-ink">{detail.completedRounds}/{detail.totalRounds}</span> completed
                    </span>
                  ) : null}
                  {detail.followUpSuggestion ? <span className="text-amber">{detail.followUpSuggestion}</span> : null}
                </div>
              </section>
            </div>

            <div className="space-y-5">
              {/* Notes */}
              <section className="card overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <h2 className="flex items-center gap-2 text-base font-bold text-ink">
                    <NotebookPen className="size-[18px] text-accent" aria-hidden /> Notes
                  </h2>
                  {notesDirty ? <span className="text-[11.5px] font-semibold text-amber">Unsaved changes</span> : null}
                </div>
                <div className="p-5">
                  <label htmlFor="workspace-notes" className="sr-only">
                    Application notes
                  </label>
                  <textarea
                    id="workspace-notes"
                    className="input min-h-44 resize-y leading-relaxed"
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      setNotesDirty(e.target.value !== detail.notes);
                    }}
                    placeholder="Prep notes, referral context, questions for the recruiter, how the interview went…"
                    maxLength={10000}
                  />
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="text-xs text-faint">{notes.length.toLocaleString()} / 10,000</span>
                    <button type="button" onClick={saveNotes} className="btn-primary btn-sm" disabled={!notesDirty || notesSaving}>
                      {notesSaving ? <Spinner /> : <Save className="size-3.5" aria-hidden />} Save notes
                    </button>
                  </div>
                </div>
              </section>

              {/* Priority signals */}
              <section className="card p-5">
                <h2 className="text-base font-bold text-ink">Signals behind your priority</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  KARO recommends <span className="font-semibold text-ink">{auto.level}</span> (score {auto.score}/100): {auto.reason}
                </p>
                {auto.factors.length > 0 ? (
                  <ul className="mt-3 space-y-1.5">
                    {auto.factors.map((factor, index) => (
                      <li key={index} className="flex gap-2 text-[13px] leading-snug text-ink/85">
                        <span className="mt-[7px] size-1 shrink-0 rounded-full bg-accent" aria-hidden />
                        {factor}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="mt-3 text-xs text-faint">
                  Your priority setting is {detail.priority}. Auto priority is only a suggestion — change it in the strip above or in Edit details.
                </p>
              </section>

              {/* Snapshot shortcuts */}
              <section className="card p-5">
                <h2 className="text-base font-bold text-ink">At a glance</h2>
                <ul className="mt-3 space-y-2.5 text-sm">
                  <li className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-muted">
                      <ListTree className="size-4 text-accent" aria-hidden /> Rounds
                    </span>
                    <button type="button" onClick={() => selectTab("timeline")} className="font-semibold text-ink hover:text-accent">
                      {detail.completedRounds}/{detail.totalRounds} done
                    </button>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-muted">
                      <FileSearch className="size-4 text-accent" aria-hidden /> Job description
                    </span>
                    <button type="button" onClick={() => selectTab("jd")} className="font-semibold text-ink hover:text-accent">
                      {!detail.jd.exists ? "Not added" : detail.jd.summary ? "Summary saved" : detail.jd.hasOriginalText ? "Ready to extract" : "Source only"}
                    </button>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-muted">
                      <Paperclip className="size-4 text-accent" aria-hidden /> Docs &amp; links
                    </span>
                    <button type="button" onClick={() => selectTab("docs")} className="font-semibold text-ink hover:text-accent">
                      {detail.documents.length} doc{detail.documents.length === 1 ? "" : "s"} · {detail.links.length} link{detail.links.length === 1 ? "" : "s"}
                    </button>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-muted">
                      <Trophy className="size-4 text-accent" aria-hidden /> Offer
                    </span>
                    <button type="button" onClick={() => selectTab("offer")} className="font-semibold text-ink hover:text-accent">
                      {detail.offer ? detail.offer.effectiveStatus : "None yet"}
                    </button>
                  </li>
                </ul>
                {detail.resumeSnapshot?.documentId ? (
                  <a href={`/api/documents/${detail.resumeSnapshot.documentId}?download=1`} className="btn-secondary btn-sm mt-4 w-full" download>
                    <FileText className="size-3.5" aria-hidden /> Download resume used
                  </a>
                ) : null}
              </section>
            </div>
          </div>
        ) : null}

        {tab === "timeline" ? <TimelinePanel detail={detail} onChanged={onChanged} /> : null}
        {tab === "jd" ? <JdPanel detail={detail} tz={tz} onChanged={onChanged} /> : null}
        {tab === "docs" ? <DocsPanel detail={detail} onChanged={onChanged} /> : null}
        {tab === "offer" ? <OfferPanel detail={detail} onChanged={onChanged} /> : null}
        {tab === "activity" ? (
          <section className="card overflow-hidden">
            <div className="border-b border-line px-5 py-4">
              <h2 className="text-base font-bold text-ink">Activity history</h2>
              <p className="mt-0.5 text-xs text-muted">An automatic, read-only log of what changed on this application and when.</p>
            </div>
            {activityGroups.length === 0 ? (
              <p className="px-5 py-8 text-sm text-muted">No activity recorded yet.</p>
            ) : (
              <div className="space-y-6 p-5">
                {activityGroups.map((group) => (
                  <div key={group.key}>
                    <h3 className="text-[11px] font-bold tracking-[0.14em] text-faint uppercase">{group.label}</h3>
                    <ul className="mt-3 space-y-3 border-l border-line pl-4">
                      {group.items.map((item) => (
                        <li key={item.id} className="relative">
                          <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-panel bg-accent" aria-hidden />
                          <p className="text-sm leading-snug text-ink/90">{item.message}</p>
                          <p className="mt-0.5 text-xs text-faint">
                            {fmtDateTime(item.createdAt, tz, "h:mm a")} · {item.type.replace(/_/g, " ")}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}
      </div>

      <ApplicationFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        tz={tz}
        resumes={resumes}
        initial={detail}
        onSaved={(application, created) => {
          setDetail(application);
          toast(created ? "Application added." : "Application details updated.");
        }}
      />

      <Modal
        open={archiveOpen}
        onClose={() => busy !== "archive" && setArchiveOpen(false)}
        title={`Archive ${detail.companyName}?`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setArchiveOpen(false)} disabled={busy === "archive"}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={confirmArchive} disabled={busy === "archive"}>
              {busy === "archive" ? <Spinner /> : <Archive className="size-4" aria-hidden />} Archive
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          Archiving removes this application from your active dashboard and list. Everything is kept — rounds, notes, documents and activity — and you can unarchive it any time from the Archive page.
        </p>
        {detail.offer?.effectiveStatus === "Accepted" ? <p className="mt-2 text-sm leading-relaxed text-green">This offer was accepted — archiving is a good way to keep it for your records.</p> : null}
      </Modal>

      <Modal
        open={trashOpen}
        onClose={() => busy !== "trash" && setTrashOpen(false)}
        title={`Move ${detail.companyName} to Trash?`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setTrashOpen(false)} disabled={busy === "trash"}>
              Keep it
            </button>
            <button type="button" className="btn-danger" onClick={confirmTrash} disabled={busy === "trash"}>
              {busy === "trash" ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Move to Trash
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          The application disappears from your active workspace and moves to Trash. You can restore it within 30 days; after that it&apos;s permanently deleted along with its rounds, notes and documents.
        </p>
      </Modal>
    </div>
  );
}
