"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Download, FileText, Pencil, Plus, Star, Trash2, Upload } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { cn, fmtDate, formatBytes } from "@/lib/format";
import type { ResumeItem } from "@/lib/types";
import { Badge, EmptyState, ErrorNote, Field, Modal, PageHeader, PageLoader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";

export function ResumesView() {
  const user = useUser();
  const { toast } = useToast();
  const tz = user.timezone;
  const fileRef = useRef<HTMLInputElement>(null);

  const [resumes, setResumes] = useState<ResumeItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [version, setVersion] = useState("");
  const [isMaster, setIsMaster] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [editing, setEditing] = useState<ResumeItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editVersion, setEditVersion] = useState("");
  const [editMaster, setEditMaster] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [deleting, setDeleting] = useState<ResumeItem | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api<{ resumes: ResumeItem[] }>("/api/resumes");
      setResumes(result.resumes);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
      setResumes((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function upload(event: FormEvent) {
    event.preventDefault();
    setUploadError(null);
    if (!name.trim()) {
      setUploadError("Give this resume a name, like “Master” or “Backend”.");
      return;
    }
    if (!file) {
      setUploadError("Choose a resume file to upload (PDF, DOCX, TXT or MD).");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("name", name.trim());
      if (version.trim()) form.append("version", version.trim());
      form.append("isMaster", isMaster ? "true" : "false");
      await api("/api/resumes", { formData: form });
      toast(`${name.trim()} added to your resume library.`);
      setName("");
      setVersion("");
      setIsMaster(false);
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      await load();
    } catch (err) {
      setUploadError(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  function openEdit(resume: ResumeItem) {
    setEditing(resume);
    setEditName(resume.name);
    setEditVersion(resume.version ?? "");
    setEditMaster(resume.isMaster);
    setEditError(null);
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setEditError(null);
    if (!editName.trim()) {
      setEditError("Resume name cannot be empty.");
      return;
    }
    setEditSaving(true);
    try {
      await api("/api/resumes", {
        method: "PATCH",
        body: { id: editing.id, name: editName.trim(), version: editVersion.trim() || null, isMaster: editMaster },
      });
      toast("Resume details updated. Existing application snapshots are unchanged.");
      setEditing(null);
      await load();
    } catch (err) {
      setEditError(errorMessage(err));
    } finally {
      setEditSaving(false);
    }
  }

  async function toggleMaster(resume: ResumeItem) {
    try {
      await api("/api/resumes", { method: "PATCH", body: { id: resume.id, isMaster: !resume.isMaster } });
      toast(!resume.isMaster ? `${resume.name} marked as your master resume.` : `${resume.name} is no longer marked as master.`);
      await load();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/resumes?id=${encodeURIComponent(deleting.id)}`, { method: "DELETE" });
      toast("Resume removed from your library. Applications that used it keep their original snapshot.");
      setDeleting(null);
      await load();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const list = resumes ?? [];

  return (
    <div className="animate-rise">
      <PageHeader
        title="Resumes"
        subtitle="Your resume library. When you link a resume to an application, KARO snapshots it there — so every application always remembers exactly which version you used."
        actions={
          <Link href="/applications?new=1" className="btn-secondary">
            <Plus className="size-4" aria-hidden /> Add application
          </Link>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="min-w-0">
          {error ? <ErrorNote message={error} onRetry={load} /> : null}
          {resumes === null ? (
            <PageLoader label="Loading resumes…" />
          ) : list.length === 0 ? (
            <EmptyState
              icon={<FileText className="size-5" aria-hidden />}
              title="No resumes in your library yet"
              description="Upload the versions you actually send to companies — for example a Master resume and a Backend-focused one. Link one to each application and KARO keeps a snapshot of it forever."
            />
          ) : (
            <ul className="space-y-3">
              {list.map((resume) => (
                <li key={resume.id} className="card p-4 sm:p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3.5">
                      <div
                        className={cn(
                          "flex size-10 shrink-0 items-center justify-center rounded-xl border",
                          resume.isMaster ? "border-accent/30 bg-accent/10 text-accent" : "border-line bg-panel-2 text-muted",
                        )}
                      >
                        <FileText className="size-[18px]" aria-hidden />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[15px] font-bold text-ink">{resume.name}</h2>
                          {resume.version ? <Badge tone="muted">{resume.version}</Badge> : null}
                          {resume.isMaster ? (
                            <Badge tone="accent">
                              <Star className="size-3" aria-hidden /> Master
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 truncate text-[13px] text-muted">
                          {resume.fileName ?? "No file attached"}
                          {resume.size ? ` · ${formatBytes(resume.size)}` : ""}
                        </p>
                        <p className="mt-1 text-xs text-faint">
                          Added {fmtDate(resume.createdAt, tz, "dd MMM yyyy")} · Used in{" "}
                          <span className="font-semibold text-muted">
                            {resume.usageCount} active application{resume.usageCount === 1 ? "" : "s"}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {resume.documentId ? (
                        <a
                          href={`/api/documents/${resume.documentId}?download=1`}
                          className="btn-secondary btn-sm"
                          download
                          aria-label={`Download ${resume.name}`}
                        >
                          <Download className="size-3.5" aria-hidden /> Download
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => toggleMaster(resume)}
                        className={cn("btn-icon size-9", resume.isMaster && "border-accent/40 text-accent")}
                        aria-label={resume.isMaster ? `Unmark ${resume.name} as master` : `Mark ${resume.name} as master`}
                        title={resume.isMaster ? "Unmark as master" : "Mark as master"}
                      >
                        <Star className={cn("size-4", resume.isMaster && "fill-current")} aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(resume)}
                        className="btn-icon size-9"
                        aria-label={`Edit ${resume.name}`}
                        title="Edit"
                      >
                        <Pencil className="size-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(resume)}
                        className="btn-icon size-9 hover:border-red/40 hover:text-red"
                        aria-label={`Delete ${resume.name}`}
                        title="Remove from library"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <section className="card h-fit overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Upload className="size-[18px] text-accent" aria-hidden /> Add a resume
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">PDF, DOCX, TXT or MD up to 10 MB. Files are stored privately and only downloadable by you.</p>
          </div>
          <form onSubmit={upload} className="space-y-4 p-5" noValidate>
            {uploadError ? (
              <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
                {uploadError}
              </div>
            ) : null}
            <Field label="Resume name *" htmlFor="res-name">
              <input
                id="res-name"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Master, Backend, Data Science"
                maxLength={80}
                required
              />
            </Field>
            <Field label="Version label (optional)" htmlFor="res-version" hint="A short note like “v3” or “2026” to tell versions apart.">
              <input
                id="res-version"
                className="input"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="e.g. v3"
                maxLength={30}
              />
            </Field>
            <Field label="File *" htmlFor="res-file">
              <input
                ref={fileRef}
                id="res-file"
                type="file"
                accept=".pdf,.doc,.docx,.txt,.md,application/pdf"
                className="input file:mr-3 file:rounded-lg file:border-0 file:bg-accent/15 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-accent"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                required
              />
            </Field>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-panel-2/60 p-3.5">
              <input type="checkbox" className="mt-0.5 size-4 accent-[#c7e66b]" checked={isMaster} onChange={(e) => setIsMaster(e.target.checked)} />
              <span className="text-sm leading-relaxed text-muted">
                <span className="font-semibold text-ink">This is my master resume.</span> Only one resume can be master; marking this one replaces the previous master.
              </span>
            </label>
            <button type="submit" className="btn-primary w-full" disabled={uploading}>
              {uploading ? <Spinner /> : <Upload className="size-4" aria-hidden />} Add to library
            </button>
            <p className="text-xs leading-relaxed text-faint">
              Removing a resume from this library never changes applications that already used it — their snapshot and file stay available from the application workspace.
            </p>
          </form>
        </section>
      </div>

      <Modal
        open={Boolean(editing)}
        onClose={() => !editSaving && setEditing(null)}
        title="Edit resume details"
        description="Changes here affect future use. Applications that already used this resume keep their original snapshot."
        footer={
          <>
            <button type="button" onClick={() => setEditing(null)} className="btn-ghost" disabled={editSaving}>
              Cancel
            </button>
            <button type="submit" form="resume-edit-form" className="btn-primary" disabled={editSaving}>
              {editSaving ? <Spinner /> : null} Save changes
            </button>
          </>
        }
      >
        <form id="resume-edit-form" onSubmit={saveEdit} className="space-y-4" noValidate>
          {editError ? (
            <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
              {editError}
            </div>
          ) : null}
          <Field label="Resume name" htmlFor="res-edit-name">
            <input id="res-edit-name" className="input" value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={80} required />
          </Field>
          <Field label="Version label" htmlFor="res-edit-version">
            <input id="res-edit-version" className="input" value={editVersion} onChange={(e) => setEditVersion(e.target.value)} maxLength={30} placeholder="e.g. v3" />
          </Field>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-panel-2/60 p-3.5">
            <input type="checkbox" className="mt-0.5 size-4 accent-[#c7e66b]" checked={editMaster} onChange={(e) => setEditMaster(e.target.checked)} />
            <span className="text-sm leading-relaxed text-muted">
              <span className="font-semibold text-ink">Master resume.</span> Only one resume in your library can be master.
            </span>
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => !busy && setDeleting(null)}
        title={`Remove ${deleting?.name ?? "resume"} from your library?`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setDeleting(null)} disabled={busy}>
              Keep it
            </button>
            <button type="button" className="btn-danger" onClick={confirmDelete} disabled={busy}>
              {busy ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Remove resume
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          The resume and its file will be removed from your library.{" "}
          {deleting && deleting.usageCount > 0 ? (
            <>
              <span className="font-semibold text-ink">
                {deleting.usageCount} application{deleting.usageCount === 1 ? "" : "s"} used this resume
              </span>{" "}
              — they keep their snapshot, file and download link unchanged.
            </>
          ) : (
            "It isn't linked to any active application."
          )}
        </p>
      </Modal>
    </div>
  );
}
