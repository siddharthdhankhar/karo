"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { cn, isoToLocalInput, localInputToIso } from "@/lib/format";
import { EVENT_TYPES, REMINDER_OPTIONS } from "@/lib/constants";
import type { EventItem } from "@/lib/types";
import { Field, Modal, Spinner } from "@/components/ui";

const REMINDERS = REMINDER_OPTIONS;
const MANUAL_EVENT_TYPES: string[] = EVENT_TYPES.filter((type) => type !== "Deadline" && type !== "Offer deadline");

export interface EventFormProps {
  open: boolean;
  onClose: () => void;
  tz: string;
  event?: EventItem | null;
  applications?: Array<{ id: string; companyName: string; role: string }>;
  lockedApplicationId?: string;
  defaultDate?: string;
  onSaved: (message: string) => void;
  onDeleted?: () => void;
}

export function EventFormModal({ open, onClose, tz, event, applications = [], lockedApplicationId, defaultDate, onSaved, onDeleted }: EventFormProps) {
  const editing = Boolean(event);
  const [applicationId, setApplicationId] = useState("");
  const [type, setType] = useState("Interview");
  const [title, setTitle] = useState("");
  const [startsLocal, setStartsLocal] = useState("");
  const [duration, setDuration] = useState("60");
  const [location, setLocation] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [notes, setNotes] = useState("");
  const [offsets, setOffsets] = useState<number[]>([1440, 60]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDeleting(false);
    if (event) {
      setApplicationId(event.applicationId);
      setType(MANUAL_EVENT_TYPES.includes(event.type) ? event.type : "Interview");
      setTitle(event.title);
      setStartsLocal(isoToLocalInput(event.startsAt, tz));
      setDuration(event.durationMinutes ? String(event.durationMinutes) : "");
      setLocation(event.location ?? "");
      setMeetingLink(event.meetingLink ?? "");
      setNotes(event.notes ?? "");
      setOffsets(event.reminderOffsets ?? []);
    } else {
      setApplicationId(lockedApplicationId ?? applications[0]?.id ?? "");
      setType("Interview");
      setTitle("");
      setStartsLocal(defaultDate ? `${defaultDate}T10:00` : "");
      setDuration("60");
      setLocation("");
      setMeetingLink("");
      setNotes("");
      setOffsets([1440, 60]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, event?.id]);

  function toggleOffset(value: number) {
    setOffsets((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value].sort((a, b) => b - a)));
  }

  async function onSubmit(formEvent: FormEvent) {
    formEvent.preventDefault();
    setError(null);
    if (!editing && !applicationId) return setError("Choose the application this event belongs to.");
    const startsAt = localInputToIso(startsLocal, tz);
    if (!startsAt) return setError("Choose a valid date and time.");
    const durationValue = duration.trim() === "" ? null : Number(duration);
    if (durationValue !== null && (!Number.isFinite(durationValue) || durationValue < 1 || durationValue > 1440)) {
      return setError("Duration must be between 1 and 1440 minutes.");
    }
    const reminderOffsets = [...offsets].sort((a, b) => b - a);
    setSaving(true);
    try {
      if (editing && event) {
        const rescheduled = new Date(event.startsAt).getTime() !== new Date(startsAt).getTime();
        await api(`/api/events/${event.id}`, {
          method: "PATCH",
          body: { type, title, startsAt, durationMinutes: durationValue, location: location.trim() || null, meetingLink: meetingLink.trim() || null, notes: notes.trim() || null, reminderOffsets },
        });
        onSaved(rescheduled ? "Event rescheduled. Reminders were rebuilt for the new time." : "Event updated.");
      } else {
        await api("/api/events", {
          method: "POST",
          body: {
            applicationId,
            type,
            title,
            startsAt,
            durationMinutes: durationValue,
            location: location.trim() || null,
            meetingLink: meetingLink.trim() || null,
            notes: notes.trim() || null,
            reminderOffsets,
          },
        });
        onSaved("Event added to your calendar.");
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!event) return;
    setDeleting(true);
    setError(null);
    try {
      await api(`/api/events/${event.id}`, { method: "DELETE" });
      onSaved("Event deleted. Its reminders were cancelled.");
      onDeleted?.();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setDeleting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !saving && !deleting && onClose()}
      title={editing ? "Edit event" : "Add event"}
      description={editing ? "Change the time to reschedule — reminders and the linked round update automatically." : "Anything with a date: an interview, OA, assignment deadline, follow-up call or reminder."}
      size="lg"
      footer={
        <>
          {editing && onDeleted ? (
            <button type="button" onClick={onDelete} className="btn-danger mr-auto" disabled={saving || deleting}>
              {deleting ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Delete event
            </button>
          ) : null}
          <button type="button" onClick={onClose} className="btn-ghost" disabled={saving || deleting}>
            Cancel
          </button>
          <button type="submit" form="event-form" className="btn-primary" disabled={saving || deleting}>
            {saving ? <Spinner /> : null}
            {editing ? "Save changes" : "Add event"}
          </button>
        </>
      }
    >
      <form id="event-form" onSubmit={onSubmit} className="space-y-5" noValidate>
        {error ? (
          <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
            {error}
          </div>
        ) : null}

        {!editing && !lockedApplicationId ? (
          <Field label="Application *" htmlFor="ev-app">
            <select id="ev-app" className="input" value={applicationId} onChange={(e) => setApplicationId(e.target.value)} required>
              <option value="">Choose an application…</option>
              {applications.map((app) => (
                <option key={app.id} value={app.id}>
                  {app.companyName} — {app.role}
                </option>
              ))}
            </select>
          </Field>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-[170px_1fr]">
          <Field label="Type" htmlFor="ev-type">
            <select id="ev-type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
              {MANUAL_EVENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Title *" htmlFor="ev-title">
            <input id="ev-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Technical Interview — Round 2" maxLength={160} required />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <Field label={`Starts at (${tz.replace(/_/g, " ")})`} htmlFor="ev-start">
            <input id="ev-start" type="datetime-local" className="input" value={startsLocal} onChange={(e) => setStartsLocal(e.target.value)} required />
          </Field>
          <Field label="Duration (min)" htmlFor="ev-duration">
            <input id="ev-duration" type="number" min={1} max={1440} className="input" value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="60" />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Location" htmlFor="ev-location">
            <input id="ev-location" className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Bengaluru office / Online" maxLength={200} />
          </Field>
          <Field label="Meeting link" htmlFor="ev-link">
            <input id="ev-link" className="input" value={meetingLink} onChange={(e) => setMeetingLink(e.target.value)} placeholder="https://meet.google.com/…" maxLength={500} inputMode="url" />
          </Field>
        </div>

        <Field label="Notes" htmlFor="ev-notes">
          <textarea id="ev-notes" className="input min-h-20 resize-y" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What to prepare, who you're meeting, questions to ask…" maxLength={5000} />
        </Field>

        <div>
          <p className="label">Remind me before</p>
          <div className="flex flex-wrap gap-2">
            {REMINDERS.map((option) => {
              const active = offsets.includes(option.value);
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => toggleOffset(option.value)}
                  aria-pressed={active}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
                    active ? "border-accent/50 bg-accent/12 text-accent" : "border-line bg-panel-2 text-muted hover:border-line-strong hover:text-ink",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-faint">Reminders appear in KARO while the app is open (and as browser notifications if you allow them). Past offsets are skipped automatically.</p>
        </div>
      </form>
    </Modal>
  );
}
