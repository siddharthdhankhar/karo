"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { Check, ChevronDown, ChevronUp, Copy, Sparkles } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { companySuggestion } from "@/lib/company";
import { APPLICATION_TYPES, PRIORITIES, SELECTABLE_STATUSES, SOURCE_TYPES, WORK_MODES } from "@/lib/constants";
import { cn, fmtDate, isoToLocalInput, localInputToIso, relativeTime } from "@/lib/format";
import type { ApplicationCard, ApplicationDetail, DuplicateCheckResponse, ResumeItem } from "@/lib/types";
import { Field, Modal, Spinner } from "@/components/ui";

interface Props {
  open: boolean;
  onClose: () => void;
  tz: string;
  resumes: ResumeItem[];
  /** When provided the form edits this application; otherwise it creates a new one. */
  initial?: ApplicationCard | null;
  defaultStatus?: string;
  onSaved: (application: ApplicationDetail, created: boolean) => void;
}

const selectClass = "input appearance-none pr-9";

export function ApplicationFormModal({ open, onClose, tz, resumes, initial, defaultStatus, onSaved }: Props) {
  const editing = Boolean(initial);
  const [companyName, setCompanyName] = useState("");
  const [role, setRole] = useState("");
  const [applicationType, setApplicationType] = useState<string>("Internship");
  const [status, setStatus] = useState<string>(defaultStatus ?? "Saved");
  const [priority, setPriority] = useState<string>("Auto");
  const [sourceType, setSourceType] = useState<string>("Off-campus");
  const [sourceDetail, setSourceDetail] = useState("");
  const [jobDescriptionUrl, setJobDescriptionUrl] = useState("");
  const [deadlineType, setDeadlineType] = useState<"known" | "none" | "unknown">("unknown");
  const [deadlineLocal, setDeadlineLocal] = useState("");
  const [location, setLocation] = useState("");
  const [workMode, setWorkMode] = useState("Unspecified");
  const [dateApplied, setDateApplied] = useState("");
  const [resumeId, setResumeId] = useState("");
  const [referral, setReferral] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [salary, setSalary] = useState("");
  const [notes, setNotes] = useState("");
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateCheckResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDuplicates(null);
    setSuggestion(null);
    setShowMore(Boolean(initial));
    if (initial) {
      setCompanyName(initial.companyName);
      setRole(initial.role);
      setApplicationType(initial.applicationType);
      setStatus(initial.status);
      setPriority(initial.priority);
      setSourceType(initial.sourceType);
      setSourceDetail(initial.sourceDetail ?? "");
      setJobDescriptionUrl(initial.jobDescriptionUrl ?? "");
      setDeadlineType(initial.deadlineType);
      setDeadlineLocal(isoToLocalInput(initial.deadline, tz));
      setLocation(initial.location ?? "");
      setWorkMode(initial.workMode);
      setDateApplied(initial.dateApplied ?? "");
      setResumeId(initial.resumeId ?? "");
      setReferral(initial.referral ?? "");
      setContactPerson(initial.contactPerson ?? "");
      setContactEmail(initial.contactEmail ?? "");
      setSalary(initial.salary ?? "");
      setNotes("");
    } else {
      setCompanyName("");
      setRole("");
      setApplicationType("Internship");
      setStatus(defaultStatus ?? "Saved");
      setPriority("Auto");
      setSourceType("Off-campus");
      setSourceDetail("");
      setJobDescriptionUrl("");
      setDeadlineType("unknown");
      setDeadlineLocal("");
      setLocation("");
      setWorkMode("Unspecified");
      setDateApplied("");
      setResumeId("");
      setReferral("");
      setContactPerson("");
      setContactEmail("");
      setSalary("");
      setNotes("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial?.id]);

  // Duplicate detection is advisory only: the user is always allowed to save.
  useEffect(() => {
    if (!open || companyName.trim().length < 2) {
      setDuplicates(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await api<DuplicateCheckResponse>("/api/applications/duplicates", {
          body: { companyName: companyName.trim(), role: role.trim(), excludeId: initial?.id },
          signal: controller.signal,
        });
        setDuplicates(result);
      } catch (err) {
        if ((err as Error).name !== "AbortError") setDuplicates(null);
      }
    }, 450);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [companyName, role, open, initial?.id]);

  const suggestionResult = useMemo(() => (companyName.trim() ? companySuggestion(companyName) : null), [companyName]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!companyName.trim()) return setError("Enter the company name.");
    if (!role.trim()) return setError("Enter the role you're applying for.");
    let deadline: string | null = null;
    if (deadlineType === "known") {
      deadline = localInputToIso(deadlineLocal, tz);
      if (!deadline) return setError("Enter the application deadline, or change 'Deadline' to 'No deadline' or 'Not sure yet'.");
    }
    const payload: Record<string, unknown> = {
      companyName: companyName.trim(),
      role: role.trim(),
      applicationType,
      status,
      sourceType,
      sourceDetail: sourceDetail.trim() || null,
      jobDescriptionUrl: jobDescriptionUrl.trim() || null,
      deadlineType,
      deadline,
      location: location.trim() || null,
      workMode,
      dateApplied: dateApplied || null,
      resumeId: resumeId || null,
      referral: referral.trim() || null,
      contactPerson: contactPerson.trim() || null,
      contactEmail: contactEmail.trim() || null,
      salary: salary.trim() || null,
      allowDuplicate: true,
    };
    if (priority !== "Auto") payload.priority = priority;
    if (!editing) payload.notes = notes.trim() || undefined;
    setSaving(true);
    try {
      const result = editing
        ? await api<{ application: ApplicationDetail }>(`/api/applications/${initial!.id}`, { method: "PATCH", body: payload })
        : await api<{ application: ApplicationDetail }>("/api/applications", { body: payload });
      onSaved(result.application, !editing);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Edit ${initial!.companyName}` : "Quick add application"}
      description={editing ? "Update the details of this application." : "Only company and role are required. Add deadlines and resumes now, or come back later."}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost" disabled={saving}>
            Cancel
          </button>
          <button type="submit" form="application-form" className="btn-primary" disabled={saving}>
            {saving ? <Spinner /> : null}
            {editing ? "Save changes" : "Add application"}
          </button>
        </>
      }
    >
      <form id="application-form" onSubmit={onSubmit} className="space-y-5" noValidate>
        {error ? (
          <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
            {error}
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company *" htmlFor="af-company">
            <input
              id="af-company"
              className="input"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              onBlur={() => {
                const s = companySuggestion(companyName);
                setSuggestion(s.changed ? s.suggestion : null);
              }}
              placeholder="e.g. Microsoft"
              maxLength={120}
              autoComplete="off"
              required
            />
            {suggestion ? (
              <button
                type="button"
                onClick={() => {
                  setCompanyName(suggestion);
                  setSuggestion(null);
                }}
                className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-accent/25 bg-accent/8 px-2 py-1 text-xs font-semibold text-accent hover:bg-accent/12"
              >
                <Sparkles className="size-3" aria-hidden /> Use “{suggestion}” instead
              </button>
            ) : null}
          </Field>
          <Field label="Role *" htmlFor="af-role">
            <input id="af-role" className="input" value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Software Engineer Intern" maxLength={140} autoComplete="off" required />
          </Field>
        </div>

        {duplicates && duplicates.duplicates.length > 0 ? (
          <div className="rounded-xl border border-amber/30 bg-amber/8 px-4 py-3" role="status">
            <div className="flex gap-2.5">
              <Copy className="mt-0.5 size-4 shrink-0 text-amber" aria-hidden />
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-amber">Similar application{duplicates.duplicates.length === 1 ? "" : "s"} already in your workspace</p>
                <ul className="mt-1.5 space-y-1 text-xs text-ink/85">
                  {duplicates.duplicates.slice(0, 3).map((dup) => (
                    <li key={dup.id}>
                      {dup.companyName} · {dup.role} — {dup.status} · added {relativeTime(dup.createdAt)}
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-xs text-muted">This is just a heads-up. If it&apos;s a different role or cycle, go ahead and save it.</p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Application type" htmlFor="af-type">
            <select id="af-type" className={selectClass} value={applicationType} onChange={(e) => setApplicationType(e.target.value)}>
              {APPLICATION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status" htmlFor="af-status">
            <select id="af-status" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
              {SELECTABLE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Application deadline" htmlFor="af-deadline-type">
            <select
              id="af-deadline-type"
              className={selectClass}
              value={deadlineType}
              onChange={(e) => setDeadlineType(e.target.value as "known" | "none" | "unknown")}
            >
              <option value="unknown">Not sure yet</option>
              <option value="known">Known deadline</option>
              <option value="none">No deadline (rolling)</option>
            </select>
          </Field>
          {deadlineType === "known" ? (
            <Field label={`Deadline (${tz.replace(/_/g, " ")})`} htmlFor="af-deadline">
              <input id="af-deadline" type="datetime-local" className="input" value={deadlineLocal} onChange={(e) => setDeadlineLocal(e.target.value)} required />
            </Field>
          ) : (
            <div className="hidden sm:block" aria-hidden />
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Resume used" htmlFor="af-resume" hint={resumes.length === 0 ? "No resumes in your library yet — you can add one later." : "KARO snapshots this resume with the application."}>
            <select id="af-resume" className={selectClass} value={resumeId} onChange={(e) => setResumeId(e.target.value)}>
              <option value="">Not linked</option>
              {resumes.map((resume) => (
                <option key={resume.id} value={resume.id}>
                  {resume.name}
                  {resume.version ? ` · ${resume.version}` : ""}
                  {resume.isMaster ? " (Master)" : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Priority" htmlFor="af-priority" hint={priority === "Auto" ? "Auto is calculated from deadline, status, rounds and activity." : undefined}>
            <select id="af-priority" className={selectClass} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="Auto">Auto (recommended)</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {!showMore ? (
          <div className="rounded-xl border border-dashed border-line-strong px-4 py-3">
            <button type="button" onClick={() => setShowMore(true)} className="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold text-ink hover:text-accent">
              <span>
                Add more details <span className="font-normal text-muted">— source, location, salary, contacts, notes</span>
              </span>
              <ChevronDown className="size-4 shrink-0" aria-hidden />
            </button>
          </div>
        ) : (
          <div className="space-y-5 border-t border-line pt-5">
            {!editing ? (
              <div className="flex justify-end sm:hidden">
                <button type="button" onClick={() => setShowMore(false)} className="btn-ghost btn-sm">
                  Hide extra details <ChevronUp className="size-4" aria-hidden />
                </button>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Source" htmlFor="af-source">
                <select id="af-source" className={selectClass} value={sourceType} onChange={(e) => setSourceType(e.target.value)}>
                  {SOURCE_TYPES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Source detail" htmlFor="af-source-detail">
                <input id="af-source-detail" className="input" value={sourceDetail} onChange={(e) => setSourceDetail(e.target.value)} placeholder="Referral, LinkedIn, careers site…" maxLength={120} />
              </Field>
              <Field label="Date applied" htmlFor="af-date-applied">
                <input id="af-date-applied" type="date" className="input" value={dateApplied} onChange={(e) => setDateApplied(e.target.value)} />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Location" htmlFor="af-location">
                <input id="af-location" className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Bengaluru" maxLength={120} />
              </Field>
              <Field label="Work mode" htmlFor="af-workmode">
                <select id="af-workmode" className={selectClass} value={workMode} onChange={(e) => setWorkMode(e.target.value)}>
                  {WORK_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Compensation" htmlFor="af-salary">
                <input id="af-salary" className="input" value={salary} onChange={(e) => setSalary(e.target.value)} placeholder="₹80,000 / month" maxLength={120} />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Job description URL" htmlFor="af-jdurl" hint="Stored as a link only. KARO never scrapes job pages.">
                <input id="af-jdurl" className="input" value={jobDescriptionUrl} onChange={(e) => setJobDescriptionUrl(e.target.value)} placeholder="https://careers.company.com/role/123" maxLength={500} inputMode="url" />
              </Field>
              <Field label="Referral" htmlFor="af-referral">
                <input id="af-referral" className="input" value={referral} onChange={(e) => setReferral(e.target.value)} placeholder="Referred by Ananya (Senior SDE)" maxLength={160} />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Contact person" htmlFor="af-contact">
                <input id="af-contact" className="input" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} placeholder="Priya Sharma — University Recruiter" maxLength={160} />
              </Field>
              <Field label="Contact email" htmlFor="af-contact-email">
                <input id="af-contact-email" type="email" className="input" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="recruiter@company.com" maxLength={254} />
              </Field>
            </div>

            {!editing ? (
              <Field label="Notes" htmlFor="af-notes" hint="Anything you want to remember. Avoid pasting anything you wouldn't store in a private notebook.">
                <textarea id="af-notes" className="input min-h-24 resize-y" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Referral context, prep focus, questions for the recruiter…" maxLength={10000} />
              </Field>
            ) : (
              <p className="text-xs text-muted">
                Notes, rounds, JD and documents are managed inside the application workspace.{" "}
                <Link href={`/applications/${initial!.id}`} className="link">
                  Open workspace
                </Link>
              </p>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 text-xs text-faint">
          <Check className="size-3.5 text-accent" aria-hidden /> Saved to your private workspace
          {editing && initial?.updatedAt ? <span>· last updated {fmtDate(initial.updatedAt, tz, "dd MMM yyyy")}</span> : null}
        </div>
      </form>
    </Modal>
  );
}
