"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarPlus,
  CheckCircle2,
  Clock3,
  ExternalLink,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Layers,
} from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { REMINDER_OPTIONS, ROUND_TEMPLATES } from "@/lib/constants";
import { cn, fmtDateTime } from "@/lib/format";
import type { ApplicationDetail, EventItem, RoundItem } from "@/lib/types";
import { Badge, EmptyState, Modal, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";
import { EventFormModal } from "@/components/EventFormModal";
import { CompleteRoundModal, RoundFormModal } from "@/components/workspace/RoundModals";

const ROUND_STATUS_TONE: Record<string, string> = {
  pending: "muted",
  scheduled: "blue",
  completed: "green",
  missed: "red",
  cancelled: "amber",
};

const EVENT_TONE: Record<string, string> = {
  Interview: "violet",
  Technical: "violet",
  HR: "violet",
  Managerial: "violet",
  OA: "blue",
  Assessment: "blue",
  Assignment: "amber",
  GD: "amber",
  Hackathon: "amber",
  Deadline: "red",
  "Offer deadline": "green",
  Other: "neutral",
};

const reminderLabel = (value: number): string => REMINDER_OPTIONS.find((option) => option.value === value)?.label ?? `${value} min before`;

export function TimelinePanel({ detail, onChanged }: { detail: ApplicationDetail; onChanged: () => Promise<void> | void }) {
  const { toast } = useToast();
  const user = useUser();
  const tz = user.timezone;

  const [roundModal, setRoundModal] = useState<{ open: boolean; round: RoundItem | null }>({ open: false, round: null });
  const [completing, setCompleting] = useState<RoundItem | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [eventModal, setEventModal] = useState<{ open: boolean; event: EventItem | null }>({ open: false, event: null });
  const [removeTarget, setRemoveTarget] = useState<{ kind: "round" | "event"; id: string; name: string; warn?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);

  const rounds = detail.rounds;
  const pendingRounds = useMemo(() => rounds.filter((r) => r.status === "pending" || r.status === "scheduled"), [rounds]);
  const events = useMemo(() => [...detail.events].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()), [detail.events]);
  const template = ROUND_TEMPLATES.find((t) => t.id === templateId) ?? null;

  async function moveRound(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= rounds.length) return;
    const ids = rounds.map((r) => r.id);
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    try {
      await api(`/api/applications/${detail.id}/rounds`, { method: "PUT", body: { orderedIds: ids } });
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function reopen(round: RoundItem) {
    try {
      await api(`/api/rounds/${round.id}/reopen`, { method: "POST" });
      toast(`“${round.name}” reopened.`);
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function confirmRemove() {
    if (!removeTarget) return;
    setBusy(true);
    try {
      if (removeTarget.kind === "round") {
        const result = await api<{ message?: string }>(`/api/rounds/${removeTarget.id}`, { method: "DELETE" });
        toast(result.message ?? "Round removed.");
      } else {
        await api(`/api/events/${removeTarget.id}`, { method: "DELETE" });
        toast("Event deleted. Its reminders were cancelled.");
      }
      setRemoveTarget(null);
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function applyTemplate() {
    if (!template) return;
    setTemplateBusy(true);
    try {
      const list = template.rounds.map((r) => ({ name: r.name || "Custom round", type: r.type }));
      for (const round of list) {
        await api(`/api/applications/${detail.id}/rounds`, { method: "POST", body: { name: round.name, type: round.type, notes: null, schedule: null } });
      }
      toast(`${list.length} round${list.length === 1 ? "" : "s"} added from the ${template.name} template.`);
      setTemplateId(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setTemplateBusy(false);
      await onChanged();
    }
  }

  return (
    <div className="space-y-5">
      {/* Rounds */}
      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-ink">Rounds</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              {rounds.length > 0
                ? `${rounds.filter((r) => r.status === "completed").length} of ${rounds.length} completed. Scheduling a round puts it on your calendar and starts its reminders.`
                : "Map the hiring steps you know about. Nothing is invented — KARO only schedules what you tell it."}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" onClick={() => setRoundModal({ open: true, round: null })} className="btn-primary btn-sm">
              <Plus className="size-4" aria-hidden /> Add round
            </button>
          </div>
        </div>

        {rounds.length === 0 ? (
          <EmptyState
            className="rounded-none border-0 bg-transparent"
            icon={<Layers className="size-5" aria-hidden />}
            title="No rounds yet"
            description="Add rounds manually, or start from a common template and delete what doesn't apply."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {ROUND_TEMPLATES.map((t) => (
                  <button key={t.id} type="button" onClick={() => setTemplateId(t.id)} className="btn-secondary btn-sm">
                    {t.name} template
                  </button>
                ))}
              </div>
            }
          />
        ) : (
          <>
            <ol className="divide-y divide-line">
              {rounds.map((round, index) => {
                const event = round.event;
                const done = round.status === "completed";
                return (
                  <li key={round.id} className="px-5 py-4">
                    <div className="flex items-start gap-3.5">
                      <div
                        className={cn(
                          "flex size-8 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-bold",
                          done ? "border-green/40 bg-green/10 text-green" : round.status === "scheduled" ? "border-blue/40 bg-blue/10 text-blue" : "border-line-strong bg-panel-2 text-muted",
                        )}
                        aria-hidden
                      >
                        {done ? <CheckCircle2 className="size-4" /> : index + 1}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                          <h3 className={cn("text-sm font-bold text-ink", done && "text-ink/80")}>{round.name}</h3>
                          <Badge tone="muted">{round.type === "Other" && round.customType ? round.customType : round.type}</Badge>
                          <Badge tone={ROUND_STATUS_TONE[round.status] ?? "muted"}>{round.status}</Badge>
                          {round.completedAt ? <span className="text-[11.5px] text-faint">completed {fmtDateTime(round.completedAt, tz, "dd MMM · h:mm a")}</span> : null}
                        </div>

                        {event ? (
                          <div className="mt-2.5 rounded-xl border border-line bg-panel-2/70 px-3.5 py-3">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                                <Clock3 className="size-3.5 text-accent" aria-hidden />
                                {fmtDateTime(event.startsAt, tz, "EEE dd MMM yyyy · h:mm a")}
                              </span>
                              {event.durationMinutes ? <span className="text-muted">{event.durationMinutes} min</span> : null}
                              <Badge tone={event.status === "scheduled" ? "blue" : event.status === "completed" ? "green" : event.status === "missed" ? "red" : "amber"}>{event.status}</Badge>
                              {event.rescheduledCount > 0 ? (
                                <span className="text-xs text-amber">
                                  Rescheduled ×{event.rescheduledCount}
                                  {event.originalStartsAt ? ` · originally ${fmtDateTime(event.originalStartsAt, tz, "dd MMM · h:mm a")}` : ""}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
                              {event.location ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <MapPin className="size-3.5" aria-hidden /> {event.location}
                                </span>
                              ) : null}
                              {event.meetingLink ? (
                                <a href={event.meetingLink} target="_blank" rel="noopener noreferrer nofollow" className="link inline-flex items-center gap-1">
                                  Join link <ExternalLink className="size-3" aria-hidden />
                                </a>
                              ) : null}
                              {event.reminderOffsets.length > 0 ? <span>Reminders: {event.reminderOffsets.map(reminderLabel).join(" · ")}</span> : <span>No reminders set</span>}
                            </div>
                          </div>
                        ) : (
                          <p className="mt-2 text-xs text-faint">Not scheduled yet — add a date and time when you have them.</p>
                        )}

                        {round.notes ? <p className="mt-2.5 text-[13px] leading-relaxed whitespace-pre-wrap text-ink/80">{round.notes}</p> : null}

                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {!done ? (
                            <button type="button" onClick={() => setCompleting(round)} className="btn-secondary btn-sm text-green hover:border-green/40">
                              <CheckCircle2 className="size-3.5" aria-hidden /> Complete
                            </button>
                          ) : (
                            <button type="button" onClick={() => reopen(round)} className="btn-secondary btn-sm">
                              <RotateCcw className="size-3.5" aria-hidden /> Reopen
                            </button>
                          )}
                          <button type="button" onClick={() => setRoundModal({ open: true, round })} className="btn-ghost btn-sm">
                            <Pencil className="size-3.5" aria-hidden /> Edit
                          </button>
                          <button type="button" onClick={() => moveRound(index, -1)} disabled={index === 0} className="btn-icon size-8" aria-label={`Move ${round.name} up`} title="Move up">
                            <ArrowUp className="size-3.5" aria-hidden />
                          </button>
                          <button type="button" onClick={() => moveRound(index, 1)} disabled={index === rounds.length - 1} className="btn-icon size-8" aria-label={`Move ${round.name} down`} title="Move down">
                            <ArrowDown className="size-3.5" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setRemoveTarget({
                                kind: "round",
                                id: round.id,
                                name: round.name,
                                warn: event ? "Its calendar event will be kept as a standalone event so you don't lose the date." : undefined,
                              })
                            }
                            className="btn-icon size-8 hover:border-red/40 hover:text-red"
                            aria-label={`Delete ${round.name}`}
                            title="Delete round"
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="flex flex-wrap items-center gap-2 border-t border-line bg-panel-2/40 px-5 py-3">
              <span className="text-xs font-semibold text-faint">Add from template:</span>
              {ROUND_TEMPLATES.map((t) => (
                <button key={t.id} type="button" onClick={() => setTemplateId(t.id)} className="rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-muted transition-colors hover:border-accent/40 hover:text-accent">
                  {t.name}
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Events */}
      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-ink">Calendar events</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">Every dated item on this application — scheduled rounds plus anything else you add, like a follow-up call or document deadline.</p>
          </div>
          <button type="button" onClick={() => setEventModal({ open: true, event: null })} className="btn-secondary btn-sm shrink-0">
            <CalendarPlus className="size-4" aria-hidden /> Add event
          </button>
        </div>
        {events.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">No events yet. Add a standalone event, or schedule a round above.</p>
        ) : (
          <ul className="divide-y divide-line">
            {events.map((event) => (
              <li key={event.id} className="flex flex-col gap-2.5 px-5 py-3.5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={EVENT_TONE[event.type] ?? "neutral"}>{event.type}</Badge>
                    <p className="text-sm font-bold text-ink">{event.title}</p>
                    {event.roundId ? <span className="text-[11.5px] text-faint">· round: {event.roundName ?? "linked round"}</span> : <span className="text-[11.5px] text-faint">· standalone</span>}
                  </div>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
                    <span className="inline-flex items-center gap-1.5 font-medium text-ink/90">
                      <Clock3 className="size-3.5 text-accent" aria-hidden />
                      {fmtDateTime(event.startsAt, tz, "EEE dd MMM yyyy · h:mm a")}
                      {event.durationMinutes ? ` · ${event.durationMinutes} min` : ""}
                    </span>
                    <Badge tone={event.status === "scheduled" ? "blue" : event.status === "completed" ? "green" : event.status === "missed" ? "red" : "amber"}>{event.status}</Badge>
                    {event.source === "event" && event.rescheduledCount > 0 ? <span className="text-xs text-amber">Rescheduled ×{event.rescheduledCount}</span> : null}
                  </p>
                  {event.location || event.meetingLink ? (
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      {event.location ? (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="size-3.5" aria-hidden /> {event.location}
                        </span>
                      ) : null}
                      {event.meetingLink ? (
                        <a href={event.meetingLink} target="_blank" rel="noopener noreferrer nofollow" className="link inline-flex items-center gap-1">
                          Join link <ExternalLink className="size-3" aria-hidden />
                        </a>
                      ) : null}
                    </p>
                  ) : null}
                  {event.notes ? <p className="mt-1.5 text-xs leading-relaxed whitespace-pre-wrap text-muted">{event.notes}</p> : null}
                </div>
                <button type="button" onClick={() => setEventModal({ open: true, event })} className="btn-secondary btn-sm shrink-0 self-start">
                  <Pencil className="size-3.5" aria-hidden /> Edit / reschedule
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RoundFormModal
        open={roundModal.open}
        onClose={() => setRoundModal({ open: false, round: null })}
        tz={tz}
        applicationId={detail.id}
        round={roundModal.round}
        onSaved={async (message) => {
          toast(message);
          await onChanged();
        }}
      />

      <CompleteRoundModal
        open={Boolean(completing)}
        onClose={() => setCompleting(null)}
        tz={tz}
        round={completing}
        pendingRounds={pendingRounds.filter((r) => r.id !== completing?.id)}
        onCompleted={async (message) => {
          toast(message);
          setCompleting(null);
          await onChanged();
        }}
      />

      <EventFormModal
        open={eventModal.open}
        onClose={() => setEventModal({ open: false, event: null })}
        tz={tz}
        event={eventModal.event}
        lockedApplicationId={detail.id}
        onSaved={async (message) => {
          toast(message);
          await onChanged();
        }}
        onDeleted={() => onChanged()}
      />

      {/* Template confirm */}
      <Modal
        open={Boolean(templateId)}
        onClose={() => !templateBusy && setTemplateId(null)}
        title={template ? `Add rounds from the ${template.name} template` : "Add rounds"}
        description={template?.description}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setTemplateId(null)} disabled={templateBusy}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={applyTemplate} disabled={templateBusy}>
              {templateBusy ? <Spinner /> : <Plus className="size-4" aria-hidden />} Add {template?.rounds.length ?? 0} rounds
            </button>
          </>
        }
      >
        <ul className="space-y-2">
          {template?.rounds.map((round, index) => (
            <li key={index} className="flex items-center gap-2.5 rounded-xl border border-line bg-panel-2 px-3.5 py-2.5 text-sm">
              <span className="flex size-6 items-center justify-center rounded-full border border-line-strong bg-panel font-mono text-[11px] font-bold text-muted">{index + 1}</span>
              <span className="font-semibold text-ink">{round.name || "Custom round"}</span>
              <Badge tone="muted" className="ml-auto">
                {round.type}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          These are added as unscheduled pending rounds. No dates, rounds or reminders are invented — schedule each one when you know the details. You can edit, reorder or delete any of them.
        </p>
      </Modal>

      {/* Remove confirm */}
      <Modal
        open={Boolean(removeTarget)}
        onClose={() => !busy && setRemoveTarget(null)}
        title={removeTarget?.kind === "round" ? `Delete “${removeTarget.name}”?` : `Delete “${removeTarget?.name}”?`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setRemoveTarget(null)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn-danger" onClick={confirmRemove} disabled={busy}>
              {busy ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Delete
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          {removeTarget?.kind === "round"
            ? "The round and its round-specific notes will be removed from this application's timeline."
            : "The event and its pending reminders will be removed from your calendar."}
        </p>
        {removeTarget?.warn ? <p className="mt-2 text-sm leading-relaxed text-amber">{removeTarget.warn}</p> : null}
      </Modal>
    </div>
  );
}
