"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CalendarPlus, CheckCircle2 } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { REMINDER_OPTIONS, ROUND_TYPES } from "@/lib/constants";
import { cn, isoToLocalInput, localInputToIso } from "@/lib/format";
import type { RoundItem } from "@/lib/types";
import { Field, Modal, Spinner } from "@/components/ui";

function ReminderPicker({ offsets, setOffsets }: { offsets: number[]; setOffsets: (next: number[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {REMINDER_OPTIONS.map((option) => {
        const active = offsets.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => setOffsets(active ? offsets.filter((v) => v !== option.value) : [...offsets, option.value].sort((a, b) => b - a))}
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
  );
}

export function RoundFormModal({
  open,
  onClose,
  tz,
  applicationId,
  round,
  defaultType,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  tz: string;
  applicationId: string;
  round?: RoundItem | null;
  defaultType?: string;
  onSaved: (message: string) => void;
}) {
  const editing = Boolean(round);
  const [name, setName] = useState("");
  const [type, setType] = useState("Technical");
  const [customType, setCustomType] = useState("");
  const [notes, setNotes] = useState("");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [startsLocal, setStartsLocal] = useState("");
  const [duration, setDuration] = useState("60");
  const [location, setLocation] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [offsets, setOffsets] = useState<number[]>([1440, 60]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (round) {
      setName(round.name);
      setType(round.type);
      setCustomType(round.customType ?? "");
      setNotes(round.notes ?? "");
      setScheduleEnabled(Boolean(round.event));
      setStartsLocal(isoToLocalInput(round.event?.startsAt, tz));
      setDuration(round.event?.durationMinutes ? String(round.event.durationMinutes) : "60");
      setLocation(round.event?.location ?? "");
      setMeetingLink(round.event?.meetingLink ?? "");
      setOffsets(round.event?.reminderOffsets ?? [1440, 60]);
    } else {
      setName("");
      setType(defaultType && ROUND_TYPES.includes(defaultType as (typeof ROUND_TYPES)[number]) ? defaultType : "Technical");
      setCustomType("");
      setNotes("");
      setScheduleEnabled(false);
      setStartsLocal("");
      setDuration("60");
      setLocation("");
      setMeetingLink("");
      setOffsets([1440, 60]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, round?.id]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Give this round a name.");
    let schedule: Record<string, unknown> | null = null;
    if (scheduleEnabled) {
      const startsAt = localInputToIso(startsLocal, tz);
      if (!startsAt) return setError("Choose the date and time for this round, or turn off scheduling.");
      const durationValue = duration.trim() === "" ? null : Number(duration);
      if (durationValue !== null && (!Number.isFinite(durationValue) || durationValue < 1 || durationValue > 1440)) {
        return setError("Duration must be between 1 and 1440 minutes.");
      }
      schedule = {
        startsAt,
        durationMinutes: durationValue,
        location: location.trim() || null,
        meetingLink: meetingLink.trim() || null,
        reminderOffsets: [...offsets].sort((a, b) => b - a),
      };
    }
    const payload = {
      name: name.trim(),
      type,
      customType: type === "Other" ? customType.trim() || null : null,
      notes: notes.trim() || null,
    };
    setSaving(true);
    try {
      if (editing && round) {
        const moved = round.event && schedule && new Date(round.event.startsAt).getTime() !== new Date(String(schedule.startsAt)).getTime();
        const removed = round.event && !schedule;
        await api(`/api/rounds/${round.id}`, { method: "PATCH", body: { ...payload, event: schedule } });
        onSaved(moved ? "Round rescheduled. Reminders were rebuilt for the new time." : removed ? "Round updated. Its calendar event was removed." : "Round updated.");
      } else {
        await api(`/api/applications/${applicationId}/rounds`, { method: "POST", body: { ...payload, schedule } });
        onSaved(schedule ? "Round added and scheduled on your calendar." : "Round added to the timeline.");
      }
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
      onClose={() => !saving && onClose()}
      title={editing ? "Edit round" : "Add a round"}
      description={editing ? "Rename it, change its type, or add / move / remove its calendar event." : "Map the next step in this application's hiring process. You can schedule it now or later."}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost" disabled={saving}>
            Cancel
          </button>
          <button type="submit" form="round-form" className="btn-primary" disabled={saving}>
            {saving ? <Spinner /> : null}
            {editing ? "Save round" : "Add round"}
          </button>
        </>
      }
    >
      <form id="round-form" onSubmit={onSubmit} className="space-y-5" noValidate>
        {error ? (
          <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
            {error}
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-[170px_1fr]">
          <Field label="Round type" htmlFor="rf-type">
            <select id="rf-type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
              {ROUND_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === "OA" ? "OA (Online Assessment)" : t}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Round name *" htmlFor="rf-name">
            <input id="rf-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Technical Interview" maxLength={120} required />
          </Field>
        </div>
        {type === "Other" ? (
          <Field label="Custom type label" htmlFor="rf-custom" hint="Optional. Helps you tell different custom rounds apart.">
            <input id="rf-custom" className="input" value={customType} onChange={(e) => setCustomType(e.target.value)} placeholder="e.g. Case Study" maxLength={80} />
          </Field>
        ) : null}

        <Field label="Notes" htmlFor="rf-notes">
          <textarea id="rf-notes" className="input min-h-20 resize-y" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Format, topics, duration, who interviews you, prep ideas…" maxLength={5000} />
        </Field>

        <div className="rounded-2xl border border-line bg-panel-2/60 p-4">
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-0.5 size-4 accent-[#c7e66b]" checked={scheduleEnabled} onChange={(e) => setScheduleEnabled(e.target.checked)} />
            <span>
              <span className="flex items-center gap-2 text-sm font-bold text-ink">
                <CalendarPlus className="size-4 text-accent" aria-hidden /> {editing && round?.event ? "Scheduled on your calendar" : "Schedule this round"}
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                Scheduled rounds appear on your calendar, count down on the dashboard and can trigger reminders. Uncheck to remove the event — the round stays in your timeline.
              </span>
            </span>
          </label>

          {scheduleEnabled ? (
            <div className="mt-4 space-y-4 border-t border-line pt-4">
              <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                <Field label={`Starts at (${tz.replace(/_/g, " ")})`} htmlFor="rf-start">
                  <input id="rf-start" type="datetime-local" className="input" value={startsLocal} onChange={(e) => setStartsLocal(e.target.value)} required />
                </Field>
                <Field label="Duration (min)" htmlFor="rf-duration">
                  <input id="rf-duration" type="number" min={1} max={1440} className="input" value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="60" />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Location" htmlFor="rf-location">
                  <input id="rf-location" className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Online / Bengaluru office" maxLength={200} />
                </Field>
                <Field label="Meeting link" htmlFor="rf-link">
                  <input id="rf-link" className="input" value={meetingLink} onChange={(e) => setMeetingLink(e.target.value)} placeholder="https://meet.google.com/…" maxLength={500} inputMode="url" />
                </Field>
              </div>
              <div>
                <p className="label">Remind me before</p>
                <ReminderPicker offsets={offsets} setOffsets={setOffsets} />
              </div>
            </div>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}

export function CompleteRoundModal({
  open,
  onClose,
  tz,
  round,
  pendingRounds,
  onCompleted,
}: {
  open: boolean;
  onClose: () => void;
  tz: string;
  round: RoundItem | null;
  pendingRounds: RoundItem[];
  onCompleted: (message: string) => void;
}) {
  const [next, setNext] = useState<"later" | "existing" | "create" | "none">("later");
  const [existingRoundId, setExistingRoundId] = useState("");
  const [nextName, setNextName] = useState("");
  const [nextType, setNextType] = useState("Technical");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [startsLocal, setStartsLocal] = useState("");
  const [duration, setDuration] = useState("60");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNext(pendingRounds.length > 0 ? "existing" : "later");
    setExistingRoundId(pendingRounds[0]?.id ?? "");
    setNextName("");
    setNextType("Technical");
    setScheduleEnabled(false);
    setStartsLocal("");
    setDuration("60");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, round?.id]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!round) return;
    setError(null);
    if (next === "existing" && !existingRoundId) return setError("Choose which pending round comes next.");
    if (next === "create" && !nextName.trim()) return setError("Name the next round.");
    let nextRound: Record<string, unknown> | null = null;
    if (next === "create") {
      let schedule: Record<string, unknown> | null = null;
      if (scheduleEnabled) {
        const startsAt = localInputToIso(startsLocal, tz);
        if (!startsAt) return setError("Choose a valid date and time for the next round, or turn off scheduling.");
        schedule = { startsAt, durationMinutes: duration.trim() === "" ? null : Number(duration), reminderOffsets: [1440, 60] };
      }
      nextRound = { name: nextName.trim(), type: nextType, notes: null, schedule };
    }
    setSaving(true);
    try {
      await api(`/api/rounds/${round.id}/complete`, {
        method: "POST",
        body: { next, existingRoundId: next === "existing" ? existingRoundId : null, nextRound },
      });
      const messages: Record<string, string> = {
        later: "Round marked complete. You can schedule the next one whenever you're ready.",
        existing: "Round complete — the next round is now in focus.",
        create: "Round complete, and the next round is ready in your timeline.",
        none: "Round marked complete. That was the final round in your timeline.",
      };
      onCompleted(messages[next] ?? "Round completed.");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const options: Array<{ value: typeof next; title: string; text: string; disabled?: boolean }> = [
    { value: "existing", title: "Move to an existing round", text: "Pick a pending round from your timeline to make it the next step.", disabled: pendingRounds.length === 0 },
    { value: "create", title: "Add the next round now", text: "Create the next round, with an optional date and time." },
    { value: "later", title: "I'll decide later", text: "Just mark this round complete, nothing else changes." },
    { value: "none", title: "This was the last round", text: "Mark complete without expecting further rounds." },
  ];

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={`Complete “${round?.name ?? "round"}”`}
      description="Mark this round as done and choose what happens next. The linked calendar event and application status update automatically."
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost" disabled={saving}>
            Cancel
          </button>
          <button type="submit" form="complete-round-form" className="btn-primary" disabled={saving}>
            {saving ? <Spinner /> : <CheckCircle2 className="size-4" aria-hidden />} Complete round
          </button>
        </>
      }
    >
      <form id="complete-round-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {error ? (
          <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
            {error}
          </div>
        ) : null}
        <div className="space-y-2" role="radiogroup" aria-label="What happens next">
          {options.map((option) => {
            const active = next === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={option.disabled}
                onClick={() => setNext(option.value)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                  active ? "border-accent/55 bg-accent/8 ring-2 ring-accent/10" : "border-line bg-panel-2 hover:border-line-strong",
                )}
              >
                <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", active ? "border-accent" : "border-line-strong")}>
                  {active ? <span className="size-2 rounded-full bg-accent" /> : null}
                </span>
                <span>
                  <span className="block text-sm font-bold text-ink">{option.title}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted">{option.text}</span>
                </span>
              </button>
            );
          })}
        </div>

        {next === "existing" && pendingRounds.length > 0 ? (
          <Field label="Which round comes next?" htmlFor="cr-existing">
            <select id="cr-existing" className="input" value={existingRoundId} onChange={(e) => setExistingRoundId(e.target.value)}>
              {pendingRounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.type})
                </option>
              ))}
            </select>
          </Field>
        ) : null}

        {next === "create" ? (
          <div className="space-y-4 rounded-xl border border-line bg-panel-2/60 p-4">
            <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
              <Field label="Type" htmlFor="cr-type">
                <select id="cr-type" className="input" value={nextType} onChange={(e) => setNextType(e.target.value)}>
                  {ROUND_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t === "OA" ? "OA (Online Assessment)" : t}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Round name" htmlFor="cr-name">
                <input id="cr-name" className="input" value={nextName} onChange={(e) => setNextName(e.target.value)} placeholder="e.g. HR Round" maxLength={120} />
              </Field>
            </div>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink">
              <input type="checkbox" className="size-4 accent-[#c7e66b]" checked={scheduleEnabled} onChange={(e) => setScheduleEnabled(e.target.checked)} />
              Schedule it now
            </label>
            {scheduleEnabled ? (
              <div className="grid gap-4 sm:grid-cols-[1fr_130px]">
                <Field label={`Starts at (${tz.replace(/_/g, " ")})`} htmlFor="cr-start">
                  <input id="cr-start" type="datetime-local" className="input" value={startsLocal} onChange={(e) => setStartsLocal(e.target.value)} />
                </Field>
                <Field label="Duration (min)" htmlFor="cr-duration">
                  <input id="cr-duration" type="number" min={1} max={1440} className="input" value={duration} onChange={(e) => setDuration(e.target.value)} />
                </Field>
              </div>
            ) : null}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
