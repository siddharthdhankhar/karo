"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, Download, ExternalLink, FileText, Link2, Paperclip, Trash2, Upload } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { LINK_CATEGORIES, UPLOAD_DOCUMENT_CATEGORIES } from "@/lib/constants";
import { fmtDate } from "@/lib/format";
import { formatBytes } from "@/lib/format";
import type { ApplicationDetail, DocumentItem, ExternalLinkItem } from "@/lib/types";
import { Badge, EmptyState, Field, Modal, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";

export function DocsPanel({ detail, onChanged }: { detail: ApplicationDetail; onChanged: () => Promise<void> | void }) {
  const { toast } = useToast();
  const user = useUser();
  const tz = user.timezone;
  const fileRef = useRef<HTMLInputElement>(null);

  const [docCategory, setDocCategory] = useState<string>("Cover Letter");
  const [docName, setDocName] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkCategory, setLinkCategory] = useState<string>("Application portal");
  const [addingLink, setAddingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const [removing, setRemoving] = useState<{ type: "doc" | "link"; id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function uploadDocument(event: FormEvent) {
    event.preventDefault();
    setDocError(null);
    if (!docFile) {
      setDocError("Choose a file to upload.");
      return;
    }
    setUploadingDoc(true);
    try {
      const form = new FormData();
      form.append("file", docFile);
      form.append("category", docCategory);
      if (docName.trim()) form.append("name", docName.trim());
      await api(`/api/applications/${detail.id}/documents`, { formData: form });
      toast("Document uploaded to this application.");
      setDocFile(null);
      setDocName("");
      if (fileRef.current) fileRef.current.value = "";
      await onChanged();
    } catch (err) {
      setDocError(errorMessage(err));
    } finally {
      setUploadingDoc(false);
    }
  }

  async function addLink(event: FormEvent) {
    event.preventDefault();
    setLinkError(null);
    if (!linkUrl.trim()) {
      setLinkError("Enter a URL.");
      return;
    }
    setAddingLink(true);
    try {
      await api(`/api/applications/${detail.id}/links`, {
        method: "POST",
        body: { label: linkLabel.trim() || null, url: linkUrl.trim(), category: linkCategory },
      });
      toast("Link saved.");
      setLinkLabel("");
      setLinkUrl("");
      await onChanged();
    } catch (err) {
      setLinkError(errorMessage(err));
    } finally {
      setAddingLink(false);
    }
  }

  async function confirmRemove() {
    if (!removing) return;
    setBusy(true);
    try {
      if (removing.type === "doc") {
        await api(`/api/documents/${removing.id}`, { method: "DELETE" });
        toast("Document removed.");
      } else {
        await api(`/api/links/${removing.id}`, { method: "DELETE" });
        toast("Link removed.");
      }
      setRemoving(null);
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const snapshot = detail.resumeSnapshot;

  return (
    <div className="space-y-5">
      {/* Resume used */}
      <section className="card p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
              <FileText className="size-[18px]" aria-hidden />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-ink">Resume used for this application</h2>
              {snapshot ? (
                <>
                  <p className="mt-1 text-sm text-ink/90">
                    {snapshot.name}
                    {snapshot.version ? ` · ${snapshot.version}` : ""}
                    {snapshot.isMaster ? " · Master" : ""}
                    {snapshot.fileName ? <span className="text-muted"> — {snapshot.fileName}</span> : null}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    This is a snapshot taken when the resume was linked. It stays here even if you later edit or remove that resume from your library.
                  </p>
                </>
              ) : (
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  No resume is linked to this application. Open the application&apos;s edit form to pick one from your library.
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {snapshot?.documentId ? (
              <a href={`/api/documents/${snapshot.documentId}?download=1`} className="btn-secondary btn-sm" download>
                <Download className="size-3.5" aria-hidden /> Download
              </a>
            ) : null}
            <Link href="/resumes" className="btn-ghost btn-sm">
              Resume library <ArrowUpRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        {/* Application documents */}
        <section className="card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Paperclip className="size-[18px] text-accent" aria-hidden /> Documents
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">Offer letters, assignment briefs, OA instructions, cover letters — private to your account.</p>
          </div>

          {detail.documents.length === 0 ? (
            <p className="px-5 py-5 text-sm text-muted">No documents uploaded for this application yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {detail.documents.map((doc) => (
                <DocumentRow key={doc.id} doc={doc} tz={tz} onRemove={() => setRemoving({ type: "doc", id: doc.id, name: doc.name })} />
              ))}
            </ul>
          )}

          <form onSubmit={uploadDocument} className="space-y-3 border-t border-line bg-panel-2/40 p-5">
            {docError ? (
              <div className="rounded-lg border border-red/25 bg-red/8 px-3 py-2 text-xs text-red" role="alert">
                {docError}
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Category" htmlFor="doc-category">
                <select id="doc-category" className="input" value={docCategory} onChange={(e) => setDocCategory(e.target.value)}>
                  {UPLOAD_DOCUMENT_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Display name (optional)" htmlFor="doc-name">
                <input id="doc-name" className="input" value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="e.g. Flipkart assignment brief" maxLength={120} />
              </Field>
            </div>
            <Field label="File" htmlFor="doc-file" hint="PDF, Office documents, TXT, MD, CSV, images or ZIP up to 15 MB.">
              <input
                ref={fileRef}
                id="doc-file"
                type="file"
                className="input file:mr-3 file:rounded-lg file:border-0 file:bg-accent/15 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-accent"
                onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
              />
            </Field>
            <button type="submit" className="btn-primary btn-sm" disabled={uploadingDoc}>
              {uploadingDoc ? <Spinner /> : <Upload className="size-4" aria-hidden />} Upload document
            </button>
          </form>
        </section>

        {/* Links */}
        <section className="card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Link2 className="size-[18px] text-accent" aria-hidden /> Links
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">Portals, OA platforms, interview links, recruiter profiles — anywhere you&apos;ll need to go back to.</p>
          </div>

          {detail.links.length === 0 ? (
            <p className="px-5 py-5 text-sm text-muted">No links saved yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {detail.links.map((link) => (
                <li key={link.id} className="flex items-start justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={link.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-w-0 items-center gap-1.5 text-sm font-bold text-ink hover:text-accent">
                        <span className="truncate">{link.label}</span>
                        <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                      </a>
                      <Badge tone="muted">{link.category}</Badge>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-faint">{link.url}</p>
                  </div>
                  <button type="button" onClick={() => setRemoving({ type: "link", id: link.id, name: link.label })} className="btn-icon size-8 shrink-0 hover:border-red/40 hover:text-red" aria-label={`Remove link ${link.label}`}>
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={addLink} className="space-y-3 border-t border-line bg-panel-2/40 p-5">
            {linkError ? (
              <div className="rounded-lg border border-red/25 bg-red/8 px-3 py-2 text-xs text-red" role="alert">
                {linkError}
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Label (optional)" htmlFor="link-label">
                <input id="link-label" className="input" value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} placeholder="e.g. OA platform" maxLength={80} />
              </Field>
              <Field label="Category" htmlFor="link-category">
                <select id="link-category" className="input" value={linkCategory} onChange={(e) => setLinkCategory(e.target.value)}>
                  {LINK_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="URL" htmlFor="link-url">
              <input id="link-url" className="input" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://…" maxLength={500} inputMode="url" />
            </Field>
            <button type="submit" className="btn-primary btn-sm" disabled={addingLink}>
              {addingLink ? <Spinner /> : <Link2 className="size-4" aria-hidden />} Add link
            </button>
          </form>
        </section>
      </div>

      <Modal
        open={Boolean(removing)}
        onClose={() => !busy && setRemoving(null)}
        title={removing?.type === "doc" ? "Remove this document?" : "Remove this link?"}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setRemoving(null)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn-danger" onClick={confirmRemove} disabled={busy}>
              {busy ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Remove
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          <span className="font-semibold text-ink">{removing?.name}</span> will be permanently removed from this application. This can&apos;t be undone.
        </p>
      </Modal>
    </div>
  );
}

function DocumentRow({ doc, tz, onRemove }: { doc: DocumentItem; tz: string; onRemove: () => void }) {
  return (
    <li className="flex items-start justify-between gap-3 px-5 py-3.5">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line bg-panel-2 text-muted">
          <FileText className="size-4" aria-hidden />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-bold text-ink">{doc.name}</p>
            <Badge tone="accent">{doc.category}</Badge>
          </div>
          <p className="mt-0.5 truncate text-xs text-muted">
            {doc.fileName} · {formatBytes(doc.size)} · {fmtDate(doc.createdAt, tz, "dd MMM yyyy")}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <a href={`/api/documents/${doc.id}?download=1`} className="btn-icon size-8" aria-label={`Download ${doc.name}`} title="Download" download>
          <Download className="size-3.5" aria-hidden />
        </a>
        <button type="button" onClick={onRemove} className="btn-icon size-8 hover:border-red/40 hover:text-red" aria-label={`Remove ${doc.name}`} title="Remove">
          <Trash2 className="size-3.5" aria-hidden />
        </button>
      </div>
    </li>
  );
}
