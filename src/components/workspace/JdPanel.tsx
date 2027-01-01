"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  ClipboardPaste,
  FileUp,
  Link2,
  ListChecks,
  RefreshCw,
  Save,
  ScanText,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { ROUND_TYPES, WORK_MODES } from "@/lib/constants";
import { cn, fmtDateTime } from "@/lib/format";
import type { ApplicationDetail, JdMeta, JdSummary } from "@/lib/types";
import { Badge, Field, Modal, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

const splitList = (value: string): string[] =>
  value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 60);

const joinList = (items: string[]): string => items.join(", ");

const SOURCE_LABEL: Record<string, string> = {
  text: "Pasted text",
  file: "Uploaded file",
  url: "Saved URL",
};

export function JdPanel({ detail, tz, onChanged }: { detail: ApplicationDetail; tz: string; onChanged: () => Promise<void> | void }) {
  const { toast } = useToast();
  const jd = detail.jd;
  const base = `/api/applications/${detail.id}/jd`;

  const [adding, setAdding] = useState(!jd.exists);
  const [mode, setMode] = useState<"text" | "file" | "url">("text");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState(jd.originalUrl ?? "");
  const [busy, setBusy] = useState<"source" | "extract" | "summary" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [originalText, setOriginalText] = useState<string | null>(null);
  const [originalLoading, setOriginalLoading] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const [draft, setDraft] = useState<JdSummary | null>(null);
  const [rawReq, setRawReq] = useState("");
  const [rawPref, setRawPref] = useState("");
  const [rawResp, setRawResp] = useState("");
  const [rawProcess, setRawProcess] = useState("");
  const [rawKeywords, setRawKeywords] = useState("");
  const [selectedRounds, setSelectedRounds] = useState<boolean[]>([]);
  const [applyFields, setApplyFields] = useState(true);

  function startDraft(summary: JdSummary) {
    setDraft({ ...summary });
    setRawReq(joinList(summary.requiredSkills));
    setRawPref(joinList(summary.preferredSkills));
    setRawResp(joinList(summary.responsibilities));
    setRawProcess(joinList(summary.hiringProcess));
    setRawKeywords(joinList(summary.keywords));
    setSelectedRounds(summary.likelyRounds.map(() => true));
    setApplyFields(Boolean(summary.location || summary.salary || ["On-site", "Hybrid", "Remote"].includes(summary.workMode)));
  }

  useEffect(() => {
    // If the JD was removed, go back to the add-source view.
    if (!jd.exists) {
      setAdding(true);
      setDraft(null);
      setOriginalText(null);
      setNotice(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jd.exists]);

  async function saveSource() {
    setError(null);
    setBusy("source");
    try {
      if (mode === "text") {
        if (text.trim().length < 20) throw new Error("Paste the job description text first (at least a couple of lines).");
        await api(base, { method: "PUT", body: { source: "text", text } });
        setAdding(false);
        setText("");
        await onChanged();
        await runExtract();
      } else if (mode === "file") {
        if (!file) throw new Error("Choose a JD file to upload (PDF, DOCX, TXT or MD).");
        const form = new FormData();
        form.append("file", file);
        const result = await api<{ jd: JdMeta }>(`${base}/file`, { method: "POST", formData: form });
        setAdding(false);
        setFile(null);
        setNotice(result.jd.extractionError ?? null);
        toast(result.jd.hasOriginalText ? "Job description file saved." : "File saved, but no readable text was found.", result.jd.hasOriginalText ? "success" : "info");
        await onChanged();
        if (result.jd.hasOriginalText) await runExtract();
      } else {
        if (!url.trim()) throw new Error("Enter the job posting URL.");
        await api(base, { method: "PUT", body: { source: "url", url } });
        setAdding(false);
        toast("Job posting URL saved. KARO stores the link only and never scrapes job pages.", "info");
        await onChanged();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function runExtract() {
    setError(null);
    setBusy("extract");
    try {
      const result = await api<{ draft: JdSummary; engine: "ai" | "local"; notice: string }>(`${base}/extract`, { method: "POST" });
      startDraft(result.draft);
      setNotice(result.notice);
      toast(result.engine === "ai" ? "AI draft ready for review." : "Local draft ready for review.", "success");
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function loadOriginal() {
    if (originalLoading || originalText !== null) return;
    setOriginalLoading(true);
    try {
      const result = await api<{ jd: JdMeta & { originalText: string | null } }>(base);
      setOriginalText(result.jd.originalText ?? "");
    } catch (err) {
      setOriginalText("");
      toast(errorMessage(err), "error");
    } finally {
      setOriginalLoading(false);
    }
  }

  async function saveSummary() {
    if (!draft) return;
    setError(null);
    setBusy("summary");
    try {
      const summary: JdSummary = {
        ...draft,
        requiredSkills: splitList(rawReq),
        preferredSkills: splitList(rawPref),
        responsibilities: rawResp.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 30),
        hiringProcess: rawProcess.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 30),
        keywords: splitList(rawKeywords),
        location: draft.location.trim(),
        salary: draft.salary.trim(),
        experience: draft.experience.trim(),
        education: draft.education.trim(),
        notes: draft.notes.trim(),
      };
      await api(`${base}/summary`, {
        method: "PUT",
        body: {
          summary,
          selectedRounds: summary.likelyRounds.filter((_, i) => selectedRounds[i]).map((r) => ({ name: r.name, type: r.type })),
          applyFields: applyFields
            ? {
                location: summary.location || undefined,
                salary: summary.salary || undefined,
                workMode: WORK_MODES.includes(summary.workMode as (typeof WORK_MODES)[number]) ? summary.workMode : undefined,
              }
            : undefined,
        },
      });
      setDraft(null);
      setNotice(null);
      toast("JD summary saved after your review.");
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function removeJd() {
    setBusy("remove");
    setError(null);
    try {
      await api(base, { method: "DELETE" });
      setConfirmRemove(false);
      setDraft(null);
      setOriginalText(null);
      toast("Job description removed. Your application details were not changed.");
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  function updateDraft<K extends keyof JdSummary>(key: K, value: JdSummary[K]) {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  const canExtract = jd.hasOriginalText && jd.sourceType !== "url";

  return (
    <div className="space-y-5">
      {error ? (
        <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
          {error}
        </div>
      ) : null}

      {/* Saved JD source */}
      {jd.exists && !adding ? (
        <section className="card p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-ink">Job description source</h2>
                <Badge tone="accent">
                  {jd.sourceType === "file" ? <FileUp className="size-3" aria-hidden /> : jd.sourceType === "url" ? <Link2 className="size-3" aria-hidden /> : <ClipboardPaste className="size-3" aria-hidden />}
                  {SOURCE_LABEL[jd.sourceType ?? "text"]}
                </Badge>
                {jd.extractionStatus === "succeeded" ? (
                  <Badge tone="green">
                    <CheckCircle2 className="size-3" aria-hidden /> Extracted · {jd.extractionEngine === "ai" ? "AI" : "Local rules"}
                  </Badge>
                ) : jd.extractionStatus === "failed" ? (
                  <Badge tone="red">
                    <TriangleAlert className="size-3" aria-hidden /> Extraction failed
                  </Badge>
                ) : (
                  <Badge tone="muted">Not extracted yet</Badge>
                )}
              </div>
              <div className="mt-3 space-y-1.5 text-sm text-muted">
                {jd.originalUrl ? (
                  <p className="flex flex-wrap items-center gap-x-2">
                    <span>Posting URL:</span>
                    <a href={jd.originalUrl} target="_blank" rel="noopener noreferrer nofollow" className="link inline-flex items-center gap-1 break-all">
                      {jd.originalUrl} <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
                    </a>
                  </p>
                ) : null}
                {jd.originalFileName ? (
                  <p className="flex flex-wrap items-center gap-2">
                    <span>Original file:</span>
                    <span className="font-semibold text-ink">{jd.originalFileName}</span>
                    {jd.documentId ? (
                      <a href={`/api/documents/${jd.documentId}?download=1`} className="link text-xs">
                        Download original
                      </a>
                    ) : null}
                  </p>
                ) : null}
                {!jd.hasOriginalText ? (
                  <p className="text-xs leading-relaxed text-amber">
                    {jd.sourceType === "url"
                      ? "KARO stores JD URLs only and never scrapes job pages. Paste the JD text or upload the file to enable extraction."
                      : "No readable text is stored for this JD. Replace the source to enable extraction."}
                  </p>
                ) : null}
                {jd.extractionError ? <p className="text-xs leading-relaxed text-amber">{jd.extractionError}</p> : null}
                <p className="text-xs text-faint">
                  {jd.originalTextLength ? `${jd.originalTextLength.toLocaleString()} characters in the original` : "Original text not stored"}
                  {jd.extractedAt ? ` · extracted ${fmtDateTime(jd.extractedAt, tz, "dd MMM yyyy · h:mm a")}` : ""}
                  {jd.summaryUpdatedAt ? ` · summary saved ${fmtDateTime(jd.summaryUpdatedAt, tz, "dd MMM yyyy · h:mm a")}` : ""}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {canExtract ? (
                <button type="button" onClick={runExtract} className="btn-secondary btn-sm" disabled={busy !== null}>
                  {busy === "extract" ? <Spinner /> : <RefreshCw className="size-3.5" aria-hidden />} {jd.summary ? "Re-extract" : "Extract details"}
                </button>
              ) : null}
              <button type="button" onClick={() => setAdding(true)} className="btn-secondary btn-sm" disabled={busy !== null}>
                Replace source
              </button>
              <button type="button" onClick={() => setConfirmRemove(true)} className="btn-danger btn-sm" disabled={busy !== null}>
                <Trash2 className="size-3.5" aria-hidden /> Remove
              </button>
            </div>
          </div>

          {jd.hasOriginalText ? (
            <details
              className="mt-4 rounded-xl border border-line bg-panel-2/60"
              onToggle={(event) => {
                if (event.currentTarget.open) loadOriginal();
              }}
            >
              <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-ink select-none">
                View original job description <span className="ml-1 text-xs font-normal text-faint">(preserved exactly as saved)</span>
              </summary>
              <div className="max-h-80 overflow-y-auto border-t border-line px-4 py-3">
                {originalLoading ? (
                  <div className="flex items-center gap-2 py-3 text-sm text-muted">
                    <Spinner /> Loading original text…
                  </div>
                ) : originalText ? (
                  <pre className="font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-ink/85">{originalText}</pre>
                ) : (
                  <p className="text-sm text-muted">Original text isn&apos;t available for this JD.</p>
                )}
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {/* Add / replace source */}
      {adding ? (
        <section className="card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink">{jd.exists ? "Replace the job description source" : "Add the job description"}</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Paste the text, upload the JD file, or just keep the posting link. Your original is always preserved separately from the extracted summary.
              </p>
            </div>
            {jd.exists ? (
              <button type="button" onClick={() => setAdding(false)} className="btn-ghost btn-sm shrink-0">
                Cancel
              </button>
            ) : null}
          </div>

          <div className="mt-4 inline-flex rounded-xl border border-line bg-panel-2 p-1" role="tablist" aria-label="JD source type">
            {(
              [
                { value: "text", label: "Paste text", icon: ClipboardPaste },
                { value: "file", label: "Upload file", icon: FileUp },
                { value: "url", label: "Save URL", icon: Link2 },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={mode === tab.value}
                onClick={() => setMode(tab.value)}
                className={cn("flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors", mode === tab.value ? "bg-accent/12 text-accent" : "text-muted hover:text-ink")}
              >
                <tab.icon className="size-3.5" aria-hidden /> {tab.label}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-3">
            {mode === "text" ? (
              <>
                <Field label="Job description text" htmlFor="jd-text" hint="Paste everything: responsibilities, requirements, process, location. The summary is generated from this text and never replaces it.">
                  <textarea id="jd-text" className="input min-h-56 resize-y font-sans leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the job description here…" maxLength={60000} />
                </Field>
                <button type="button" onClick={saveSource} className="btn-primary" disabled={busy !== null}>
                  {busy === "source" || busy === "extract" ? <Spinner /> : <Sparkles className="size-4" aria-hidden />} Save &amp; extract details
                </button>
              </>
            ) : null}

            {mode === "file" ? (
              <>
                <Field label="JD file" htmlFor="jd-file" hint="PDF, DOCX, TXT or MD up to 10 MB. KARO extracts the text from the file and keeps the original private.">
                  <input id="jd-file" type="file" accept=".pdf,.docx,.txt,.md,application/pdf" className="input file:mr-3 file:rounded-lg file:border-0 file:bg-accent/15 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-accent" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </Field>
                <button type="button" onClick={saveSource} className="btn-primary" disabled={busy !== null}>
                  {busy === "source" || busy === "extract" ? <Spinner /> : <Upload className="size-4" aria-hidden />} Upload &amp; extract details
                </button>
              </>
            ) : null}

            {mode === "url" ? (
              <>
                <Field label="Job posting URL" htmlFor="jd-url" hint="KARO stores this URL only — it never scrapes or fetches job pages. Extraction needs pasted text or an uploaded file.">
                  <input id="jd-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://careers.company.com/jobs/12345" maxLength={500} inputMode="url" />
                </Field>
                <button type="button" onClick={saveSource} className="btn-primary" disabled={busy !== null}>
                  {busy === "source" ? <Spinner /> : <Link2 className="size-4" aria-hidden />} Save URL
                </button>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      {notice && jd.exists && !adding ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-blue/25 bg-blue/8 px-4 py-3 text-sm leading-relaxed text-blue" role="status">
          <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{notice}</p>
        </div>
      ) : null}

      {/* Draft editor */}
      {draft ? (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-ink">
                <ScanText className="size-[18px] text-accent" aria-hidden /> Review extracted details
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                This is a <span className="font-semibold text-ink">draft</span> ({draft.engine === "ai" ? "AI-generated" : "generated by local rules"}). Correct anything that&apos;s off, then save. Nothing changes until you press Save summary.
              </p>
            </div>
            <Badge tone={draft.engine === "ai" ? "violet" : "blue"}>{draft.engine === "ai" ? "AI draft" : "Local rules draft"}</Badge>
          </div>

          <div className="space-y-5 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Required skills" htmlFor="jd-req" hint="Comma-separated.">
                <textarea id="jd-req" className="input min-h-20 resize-y" value={rawReq} onChange={(e) => setRawReq(e.target.value)} />
              </Field>
              <Field label="Preferred skills" htmlFor="jd-pref" hint="Comma-separated.">
                <textarea id="jd-pref" className="input min-h-20 resize-y" value={rawPref} onChange={(e) => setRawPref(e.target.value)} />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Experience" htmlFor="jd-exp">
                <input id="jd-exp" className="input" value={draft.experience} onChange={(e) => updateDraft("experience", e.target.value)} placeholder="e.g. 0–1 years / Freshers eligible" />
              </Field>
              <Field label="Education" htmlFor="jd-edu">
                <input id="jd-edu" className="input" value={draft.education} onChange={(e) => updateDraft("education", e.target.value)} placeholder="e.g. B.Tech in CS, graduating 2027" />
              </Field>
            </div>

            <Field label="Responsibilities" htmlFor="jd-resp" hint="One per line.">
              <textarea id="jd-resp" className="input min-h-24 resize-y" value={rawResp} onChange={(e) => setRawResp(e.target.value)} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Location" htmlFor="jd-loc">
                <input id="jd-loc" className="input" value={draft.location} onChange={(e) => updateDraft("location", e.target.value)} placeholder="Bengaluru" />
              </Field>
              <Field label="Compensation" htmlFor="jd-sal">
                <input id="jd-sal" className="input" value={draft.salary} onChange={(e) => updateDraft("salary", e.target.value)} placeholder="₹80,000 / month" />
              </Field>
              <Field label="Work mode" htmlFor="jd-mode">
                <select id="jd-mode" className="input" value={draft.workMode} onChange={(e) => updateDraft("workMode", e.target.value)}>
                  {WORK_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Hiring process (as written)" htmlFor="jd-process" hint="One step per line.">
                <textarea id="jd-process" className="input min-h-24 resize-y" value={rawProcess} onChange={(e) => setRawProcess(e.target.value)} />
              </Field>
              <Field label="Keywords" htmlFor="jd-keywords" hint="Useful for search. Comma-separated.">
                <textarea id="jd-keywords" className="input min-h-24 resize-y" value={rawKeywords} onChange={(e) => setRawKeywords(e.target.value)} />
              </Field>
            </div>

            <Field label="Your notes on this JD" htmlFor="jd-notes">
              <textarea id="jd-notes" className="input min-h-20 resize-y" value={draft.notes} onChange={(e) => updateDraft("notes", e.target.value)} placeholder="Anything the extraction missed or that you want to remember…" />
            </Field>

            <div className="rounded-2xl border border-line bg-panel-2/60 p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                <ListChecks className="size-4 text-accent" aria-hidden /> Suggested rounds from this JD
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted">Tick the rounds you want KARO to add to this application&apos;s timeline when you save. Round names and types are editable below.</p>
              {draft.likelyRounds.length === 0 ? (
                <p className="mt-3 text-sm text-muted">No hiring-process rounds were detected. You can always add rounds manually in the Timeline tab.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {draft.likelyRounds.map((round, index) => (
                    <li key={index} className={cn("flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center", selectedRounds[index] ? "border-accent/35 bg-accent/6" : "border-line bg-panel")}>
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                        <input
                          type="checkbox"
                          className="size-4 shrink-0 accent-[#c7e66b]"
                          checked={Boolean(selectedRounds[index])}
                          onChange={(e) => setSelectedRounds((prev) => prev.map((v, i) => (i === index ? e.target.checked : v)))}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-ink">{round.name}</span>
                          {round.reason ? <span className="block truncate text-xs text-muted">{round.reason}</span> : null}
                        </span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          aria-label={`Round ${index + 1} name`}
                          className="input h-9 min-w-0 flex-1 py-1.5 text-[13px] sm:w-48"
                          value={round.name}
                          maxLength={120}
                          onChange={(e) =>
                            setDraft((prev) =>
                              prev ? { ...prev, likelyRounds: prev.likelyRounds.map((r, i) => (i === index ? { ...r, name: e.target.value } : r)) } : prev,
                            )
                          }
                        />
                        <select
                          aria-label={`Round ${index + 1} type`}
                          className="input h-9 w-32 shrink-0 py-1.5 text-[13px]"
                          value={round.type}
                          onChange={(e) =>
                            setDraft((prev) =>
                              prev ? { ...prev, likelyRounds: prev.likelyRounds.map((r, i) => (i === index ? { ...r, type: e.target.value } : r)) } : prev,
                            )
                          }
                        >
                          {ROUND_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {selectedRounds.some(Boolean) ? (
                <p className="mt-2.5 text-xs text-faint">
                  {selectedRounds.filter(Boolean).length} round{selectedRounds.filter(Boolean).length === 1 ? "" : "s"} will be added to your timeline. Rounds already in the timeline are not automatically removed or merged.
                </p>
              ) : null}
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line bg-panel-2/60 p-4">
              <input type="checkbox" className="mt-0.5 size-4 accent-[#c7e66b]" checked={applyFields} onChange={(e) => setApplyFields(e.target.checked)} />
              <span className="text-sm leading-relaxed text-muted">
                <span className="font-semibold text-ink">Also update the application&apos;s location, compensation and work mode</span> from this summary (only fields that are filled in above).
              </span>
            </label>

            <div className="flex flex-col-reverse gap-2 border-t border-line pt-5 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setDraft(null)} className="btn-ghost" disabled={busy !== null}>
                Discard draft
              </button>
              <button type="button" onClick={saveSummary} className="btn-primary" disabled={busy !== null}>
                {busy === "summary" ? <Spinner /> : <Save className="size-4" aria-hidden />} Save summary
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {/* Saved summary (read-only) */}
      {!draft && jd.summary ? (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-ink">Saved JD summary</h2>
              <p className="mt-0.5 text-xs text-muted">
                Reviewed and saved{jd.summaryUpdatedAt ? ` ${fmtDateTime(jd.summaryUpdatedAt, tz, "dd MMM yyyy · h:mm a")}` : ""}. The original JD is stored separately and was never modified.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canExtract ? (
                <button type="button" onClick={runExtract} className="btn-secondary btn-sm" disabled={busy !== null}>
                  {busy === "extract" ? <Spinner /> : <RefreshCw className="size-3.5" aria-hidden />} Extract again
                </button>
              ) : null}
              <button type="button" onClick={() => startDraft(jd.summary!)} className="btn-primary btn-sm" disabled={busy !== null}>
                Edit summary
              </button>
            </div>
          </div>
          <SummaryView summary={jd.summary} />
        </section>
      ) : null}

      {!draft && jd.exists && !jd.summary ? (
        <section className="card p-6 text-center">
          <Sparkles className="mx-auto size-6 text-accent" aria-hidden />
          <h3 className="mt-3 text-base font-bold text-ink">No summary yet</h3>
          <p className="mx-auto mt-1.5 max-w-lg text-sm leading-relaxed text-muted">
            {canExtract
              ? "Extract the key details from this job description into an editable draft. It covers skills, education, responsibilities, logistics and likely rounds."
              : "Summary extraction needs pasted JD text or an uploaded file. Replace the source above to get started."}
          </p>
          {canExtract ? (
            <button type="button" onClick={runExtract} className="btn-primary mt-5" disabled={busy !== null}>
              {busy === "extract" ? <Spinner /> : <Sparkles className="size-4" aria-hidden />} Extract details
            </button>
          ) : null}
        </section>
      ) : null}

      <Modal
        open={confirmRemove}
        onClose={() => !busy && setConfirmRemove(false)}
        title="Remove this job description?"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setConfirmRemove(false)} disabled={busy === "remove"}>
              Keep it
            </button>
            <button type="button" className="btn-danger" onClick={removeJd} disabled={busy === "remove"}>
              {busy === "remove" ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Remove JD
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          The original JD text or file and the saved summary will be deleted. Your application details (location, compensation, rounds, status) stay exactly as they are. This can&apos;t be undone.
        </p>
      </Modal>
    </div>
  );
}

function SummaryView({ summary }: { summary: JdSummary }) {
  const groups: Array<{ label: string; items: string[] }> = [
    { label: "Required skills", items: summary.requiredSkills },
    { label: "Preferred skills", items: summary.preferredSkills },
    { label: "Responsibilities", items: summary.responsibilities },
    { label: "Hiring process", items: summary.hiringProcess },
  ];
  const facts: Array<[string, string]> = [
    ["Experience", summary.experience],
    ["Education", summary.education],
    ["Location", summary.location],
    ["Compensation", summary.salary],
    ["Work mode", summary.workMode],
  ];
  return (
    <div className="space-y-5 p-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {facts.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-panel-2/60 px-3.5 py-3">
            <p className="text-[10.5px] font-bold tracking-[0.12em] text-faint uppercase">{label}</p>
            <p className="mt-1 text-sm font-semibold break-words text-ink">{value || <span className="font-normal text-faint">Not specified</span>}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {groups.map((group) => (
          <div key={group.label}>
            <h3 className="text-[11px] font-bold tracking-[0.14em] text-faint uppercase">{group.label}</h3>
            {group.items.length === 0 ? (
              <p className="mt-1.5 text-sm text-faint">None listed</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {group.label === "Responsibilities" || group.label === "Hiring process" ? (
                  <ul className="w-full space-y-1.5 text-sm leading-relaxed text-ink/85">
                    {group.items.map((item, index) => (
                      <li key={index} className="flex gap-2">
                        <span className="mt-[7px] size-1 shrink-0 rounded-full bg-accent" aria-hidden />
                        {item}
                      </li>
                    ))}
                  </ul>
                ) : (
                  group.items.map((item, index) => (
                    <span key={index} className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs font-medium text-ink/90">
                      {item}
                    </span>
                  ))
                )}
              </div>
            )}
          </div>
        ))}

        <div>
          <h3 className="text-[11px] font-bold tracking-[0.14em] text-faint uppercase">Suggested rounds</h3>
          {summary.likelyRounds.length === 0 ? (
            <p className="mt-1.5 text-sm text-faint">None detected</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {summary.likelyRounds.map((round, index) => (
                <Badge key={index} tone="violet">
                  {round.name} · {round.type}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </div>

      {summary.keywords.length > 0 ? (
        <div>
          <h3 className="text-[11px] font-bold tracking-[0.14em] text-faint uppercase">Keywords</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">{summary.keywords.join(" · ")}</p>
        </div>
      ) : null}
      {summary.notes ? (
        <div>
          <h3 className="text-[11px] font-bold tracking-[0.14em] text-faint uppercase">Your notes</h3>
          <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-ink/85">{summary.notes}</p>
        </div>
      ) : null}
    </div>
  );
}
