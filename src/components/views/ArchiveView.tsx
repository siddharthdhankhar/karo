"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Archive, ArchiveRestore, ArrowUpRight, BriefcaseBusiness, Search, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { cn, fmtDate, relativeTime } from "@/lib/format";
import type { ApplicationCard, ApplicationDetail, OfferItem } from "@/lib/types";
import { Badge, EmptyState, ErrorNote, Modal, PageHeader, PageLoader, PriorityBadge, StatusBadge, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";

interface ArchivedCard extends ApplicationCard {
  offer?: OfferItem | null;
}

export function ArchiveView() {
  const user = useUser();
  const { toast } = useToast();
  const tz = user.timezone;

  const [apps, setApps] = useState<ArchivedCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [restoring, setRestoring] = useState<ArchivedCard | null>(null);
  const [trashing, setTrashing] = useState<ArchivedCard | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api<{ applications: ArchivedCard[] }>("/api/archive");
      setApps(result.applications);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
      setApps((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const list = apps ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((app) =>
      [app.companyName, app.role, app.location ?? "", app.status, app.sourceDetail ?? ""].some((value) => value.toLowerCase().includes(q)),
    );
  }, [apps, query]);

  async function confirmRestore() {
    if (!restoring) return;
    setBusy(true);
    try {
      const result = await api<{ application: ApplicationDetail }>(`/api/applications/${restoring.id}/archive`, { method: "POST", body: { undo: true } });
      toast(`${result.application.companyName} restored to your active applications.`);
      setRestoring(null);
      await load();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function confirmTrash() {
    if (!trashing) return;
    setBusy(true);
    try {
      await api(`/api/applications/${trashing.id}`, { method: "DELETE" });
      toast(`${trashing.companyName} moved to Trash. It stays recoverable for 30 days.`);
      setTrashing(null);
      await load();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const total = apps?.length ?? 0;

  return (
    <div className="animate-rise">
      <PageHeader
        title="Archive"
        subtitle="Applications you've finished with — accepted offers, closed roles, or anything you want out of your active workspace. Everything is kept and you can restore any time."
        actions={
          <Link href="/applications" className="btn-secondary">
            <BriefcaseBusiness className="size-4" aria-hidden /> Active applications
          </Link>
        }
      />

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {apps === null ? (
        <PageLoader label="Loading archive…" />
      ) : total === 0 ? (
        <EmptyState
          icon={<Archive className="size-5" aria-hidden />}
          title="Nothing archived yet"
          description="Archiving keeps an application's rounds, notes, documents and activity intact while removing it from your active list and dashboard. Use Archive from any application or its workspace."
        />
      ) : (
        <>
          <div className="card mb-5 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="input h-10 py-2 pr-4 pl-10"
                placeholder="Search archived applications…"
                aria-label="Search archived applications"
                maxLength={120}
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<Search className="size-5" aria-hidden />}
              title={`No archived applications match “${query.trim()}”`}
              description="Try a different company or role."
              action={
                <button type="button" onClick={() => setQuery("")} className="btn-secondary">
                  Clear search
                </button>
              }
            />
          ) : (
            <div className="card overflow-hidden">
              <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-4 border-b border-line bg-panel-2/50 px-5 py-2.5 text-[11px] font-bold tracking-[0.12em] text-faint uppercase lg:grid">
                <span>Company & role</span>
                <span>Outcome</span>
                <span>Archived</span>
                <span className="sr-only">Actions</span>
              </div>
              <ul className="divide-y divide-line">
                {filtered.map((app) => (
                  <li key={app.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-center lg:gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line bg-panel-2 text-[12px] font-bold text-accent" aria-hidden>
                        {app.companyName.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-ink">{app.companyName}</span>
                        <span className="block truncate text-xs text-muted">{app.role}</span>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={app.status} />
                      <PriorityBadge priority={app.priority} />
                      {app.offerEffectiveStatus ? (
                        <Badge tone={app.offerEffectiveStatus === "Accepted" ? "green" : app.offerEffectiveStatus === "Pending" ? "amber" : "muted"}>
                          Offer: {app.offerEffectiveStatus}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="text-xs text-muted">
                      <span className="block">{app.archivedAt ? fmtDate(app.archivedAt, tz, "dd MMM yyyy") : "—"}</span>
                      <span className="block text-faint">
                        {app.archivedAt ? relativeTime(app.archivedAt) : ""} · {app.completedRounds}/{app.totalRounds} rounds done
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <Link href={`/applications/${app.id}`} className="btn-ghost btn-sm">
                        <ArrowUpRight className="size-3.5" aria-hidden /> Open
                      </Link>
                      <button type="button" onClick={() => setRestoring(app)} className="btn-secondary btn-sm">
                        <ArchiveRestore className="size-3.5" aria-hidden /> Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrashing(app)}
                        className="btn-icon size-8 hover:border-red/40 hover:text-red"
                        aria-label={`Move ${app.companyName} to trash`}
                        title="Move to Trash"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <Modal
        open={Boolean(restoring)}
        onClose={() => !busy && setRestoring(null)}
        title={`Restore ${restoring?.companyName ?? "application"}?`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setRestoring(null)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={confirmRestore} disabled={busy}>
              {busy ? <Spinner /> : <ArchiveRestore className="size-4" aria-hidden />} Restore to active
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          This application will return to your active applications and dashboard with all its rounds, notes, documents and activity intact.
        </p>
      </Modal>

      <Modal
        open={Boolean(trashing)}
        onClose={() => !busy && setTrashing(null)}
        title={`Move ${trashing?.companyName ?? "application"} to Trash?`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setTrashing(null)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn-danger" onClick={confirmTrash} disabled={busy}>
              {busy ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Move to Trash
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          The application moves to Trash and can be restored from there within 30 days. After 30 days it is permanently deleted.
        </p>
      </Modal>
    </div>
  );
}
