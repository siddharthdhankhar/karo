"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArchiveRestore, BriefcaseBusiness, Clock3, Trash2, TriangleAlert } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { cn, fmtDate } from "@/lib/format";
import type { ApplicationCard } from "@/lib/types";
import { Badge, EmptyState, ErrorNote, Modal, PageHeader, PageLoader, StatusBadge, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";

interface TrashCard extends ApplicationCard {
  daysRemaining: number;
  purgeAt: string;
}

interface TrashResponse {
  applications: TrashCard[];
  purged?: number;
}

export function TrashView() {
  const user = useUser();
  const { toast } = useToast();
  const tz = user.timezone;

  const [apps, setApps] = useState<TrashCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<TrashCard | null>(null);
  const [emptyOpen, setEmptyOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api<TrashResponse>("/api/trash");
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

  async function restore(app: TrashCard) {
    setRestoringId(app.id);
    try {
      await api(`/api/applications/${app.id}/restore`, { method: "POST" });
      toast(`${app.companyName} restored to your active applications.`);
      await load();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setRestoringId(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/applications/${deleting.id}/restore`, { method: "DELETE" });
      toast(`${deleting.companyName} permanently deleted.`);
      setDeleting(null);
      await load();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function confirmEmpty() {
    setBusy(true);
    try {
      const result = await api<{ message?: string; deleted?: number }>("/api/trash", { method: "DELETE" });
      toast(result.message ?? "Trash emptied.");
      setEmptyOpen(false);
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
        title="Trash"
        subtitle="Deleted applications stay here for 30 days before being permanently removed. Restore anything you still need — notes, rounds, documents and history come back too."
        actions={
          total > 0 ? (
            <button type="button" onClick={() => setEmptyOpen(true)} className="btn-danger">
              <Trash2 className="size-4" aria-hidden /> Empty trash
            </button>
          ) : undefined
        }
      />

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {apps === null ? (
        <PageLoader label="Loading trash…" />
      ) : total === 0 ? (
        <EmptyState
          icon={<Trash2 className="size-5" aria-hidden />}
          title="Trash is empty"
          description="When you move an application to Trash, it waits here for 30 days so you can restore it by mistake-proofing. Nothing is here right now."
          action={
            <Link href="/applications" className="btn-secondary">
              <BriefcaseBusiness className="size-4" aria-hidden /> Back to applications
            </Link>
          }
        />
      ) : (
        <>
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-line bg-panel-2/60 px-4 py-3 text-xs leading-relaxed text-muted">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber" aria-hidden />
            <p>
              Applications in Trash are hidden from your dashboard, search and calendar, and their reminders are paused. After 30 days they are deleted automatically.
            </p>
          </div>
          <ul className="space-y-3">
            {apps.map((app) => (
              <li key={app.id} className="card p-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-panel-2 text-[13px] font-bold text-muted" aria-hidden>
                      {app.companyName.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[15px] font-bold text-ink">{app.companyName}</h2>
                        <StatusBadge status={app.status} />
                      </div>
                      <p className="mt-0.5 truncate text-[13px] text-muted">{app.role}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock3 className="size-3.5" aria-hidden />
                          Moved to Trash {app.deletedAt ? fmtDate(app.deletedAt, tz, "dd MMM yyyy") : "recently"}
                        </span>
                        <span
                          className={cn(
                            "rounded-md px-1.5 py-0.5 font-semibold",
                            app.daysRemaining <= 3 ? "bg-red/10 text-red" : app.daysRemaining <= 7 ? "bg-amber/10 text-amber" : "bg-panel-2 text-muted",
                          )}
                        >
                          {app.daysRemaining <= 0 ? "Deleted today" : `${app.daysRemaining} day${app.daysRemaining === 1 ? "" : "s"} left`} · permanent on{" "}
                          {fmtDate(app.purgeAt, tz, "dd MMM yyyy")}
                        </span>
                        <Badge tone="muted">
                          {app.completedRounds}/{app.totalRounds} rounds
                        </Badge>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button type="button" onClick={() => restore(app)} className="btn-primary btn-sm" disabled={restoringId === app.id || busy}>
                      {restoringId === app.id ? <Spinner /> : <ArchiveRestore className="size-3.5" aria-hidden />} Restore
                    </button>
                    <button type="button" onClick={() => setDeleting(app)} className="btn-danger btn-sm" disabled={busy}>
                      <Trash2 className="size-3.5" aria-hidden /> Delete forever
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <Modal
        open={Boolean(deleting)}
        onClose={() => !busy && setDeleting(null)}
        title={`Permanently delete ${deleting?.companyName ?? "application"}?`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setDeleting(null)} disabled={busy}>
              Keep it
            </button>
            <button type="button" className="btn-danger" onClick={confirmDelete} disabled={busy}>
              {busy ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Delete forever
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          This permanently deletes the application along with its rounds, notes, documents, links, offer details and activity history. It cannot be undone.
        </p>
      </Modal>

      <Modal
        open={emptyOpen}
        onClose={() => !busy && setEmptyOpen(false)}
        title="Empty Trash?"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setEmptyOpen(false)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn-danger" onClick={confirmEmpty} disabled={busy}>
              {busy ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Empty trash ({total})
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          All {total} application{total === 1 ? "" : "s"} in Trash will be permanently deleted right now, including their rounds, notes, documents and history. This cannot be undone.
        </p>
      </Modal>
    </div>
  );
}
