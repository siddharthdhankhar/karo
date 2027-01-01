"use client";

import { useEffect, useState, type FormEvent } from "react";
import { BadgeCheck, CalendarCheck2, Save, Trash2, Trophy } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { OFFER_STATUSES as OFFER_STATUS_LIST } from "@/lib/constants";
import { fmtDate, isoToLocalInput, localInputToIso } from "@/lib/format";
import type { ApplicationDetail } from "@/lib/types";
import { Badge, Field, Modal, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";

export function OfferPanel({ detail, onChanged }: { detail: ApplicationDetail; onChanged: () => Promise<void> | void }) {
  const { toast } = useToast();
  const user = useUser();
  const tz = user.timezone;
  const offer = detail.offer;

  const [editing, setEditing] = useState(!offer);
  const [offerStatus, setOfferStatus] = useState("Pending");
  const [offerDate, setOfferDate] = useState("");
  const [position, setPosition] = useState("");
  const [compensation, setCompensation] = useState("");
  const [joiningDate, setJoiningDate] = useState("");
  const [deadlineLocal, setDeadlineLocal] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!offer) {
      setEditing(true);
      setOfferStatus("Pending");
      setOfferDate("");
      setPosition(detail.role);
      setCompensation(detail.salary ?? "");
      setJoiningDate("");
      setDeadlineLocal("");
      setNotes("");
      return;
    }
    setEditing(false);
    setOfferStatus(offer.offerStatus);
    setOfferDate(offer.offerDate ?? "");
    setPosition(offer.position ?? "");
    setCompensation(offer.compensation ?? "");
    setJoiningDate(offer.joiningDate ?? "");
    setDeadlineLocal(isoToLocalInput(offer.acceptanceDeadline, tz));
    setNotes(offer.notes ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offer?.updatedAt, offer?.id, detail.id]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    let acceptanceDeadline: string | null = null;
    if (deadlineLocal) {
      acceptanceDeadline = localInputToIso(deadlineLocal, tz);
      if (!acceptanceDeadline) return setError("Enter a valid acceptance deadline, or leave it empty.");
    }
    setSaving(true);
    try {
      await api(`/api/applications/${detail.id}/offer`, {
        method: "PUT",
        body: {
          offerStatus,
          offerDate: offerDate || null,
          position: position.trim() || null,
          compensation: compensation.trim() || null,
          joiningDate: joiningDate || null,
          acceptanceDeadline,
          notes: notes.trim() || null,
        },
      });
      toast("Offer details saved.");
      setEditing(false);
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function removeOffer() {
    setDeleting(true);
    try {
      await api(`/api/applications/${detail.id}/offer`, { method: "DELETE" });
      setConfirmDelete(false);
      toast("Offer details removed. The application status was not changed.");
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  }

  if (!offer && !editing) return null;

  if (offer && !editing) {
    const facts: Array<[string, string]> = [
      ["Offer date", offer.offerDate ? fmtDate(`${offer.offerDate}T12:00:00Z`, "UTC", "dd MMM yyyy") : "—"],
      ["Position", offer.position || "—"],
      ["Compensation", offer.compensation || "—"],
      ["Joining date", offer.joiningDate ? fmtDate(`${offer.joiningDate}T12:00:00Z`, "UTC", "dd MMM yyyy") : "—"],
      ["Acceptance deadline", offer.acceptanceDeadline ? fmtDate(offer.acceptanceDeadline, tz, "dd MMM yyyy · h:mm a") : "No deadline set"],
    ];
    return (
      <div className="space-y-5">
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl border border-green/25 bg-green/10 text-green">
                <Trophy className="size-[18px]" aria-hidden />
              </div>
              <div>
                <h2 className="text-base font-bold text-ink">Offer details</h2>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                  Status
                  <Badge tone={offer.effectiveStatus === "Accepted" ? "green" : offer.effectiveStatus === "Pending" ? "amber" : offer.effectiveStatus === "Expired" ? "red" : "muted"}>{offer.effectiveStatus}</Badge>
                  {offer.expired ? <span className="text-amber">Deadline passed while still marked Pending — update the decision.</span> : null}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setEditing(true)} className="btn-secondary btn-sm">
                Edit offer
              </button>
              <button type="button" onClick={() => setConfirmDelete(true)} className="btn-danger btn-sm">
                <Trash2 className="size-3.5" aria-hidden /> Remove
              </button>
            </div>
          </div>
          <dl className="grid gap-x-6 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-[10.5px] font-bold tracking-[0.12em] text-faint uppercase">{label}</dt>
                <dd className="mt-1 text-sm font-semibold break-words text-ink">{value}</dd>
              </div>
            ))}
          </dl>
          {offer.notes ? (
            <div className="border-t border-line px-5 py-4">
              <p className="text-[10.5px] font-bold tracking-[0.12em] text-faint uppercase">Decision notes</p>
              <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-ink/85">{offer.notes}</p>
            </div>
          ) : null}
        </section>

        <Modal
          open={confirmDelete}
          onClose={() => !deleting && setConfirmDelete(false)}
          title="Remove offer details?"
          size="sm"
          footer={
            <>
              <button type="button" className="btn-ghost" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                Keep it
              </button>
              <button type="button" className="btn-danger" onClick={removeOffer} disabled={deleting}>
                {deleting ? <Spinner /> : <Trash2 className="size-4" aria-hidden />} Remove offer
              </button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-muted">
            Offer date, compensation, deadlines and notes will be removed, and the offer acceptance reminder is cancelled. The application&apos;s own status (for example “Offer”) stays as it is — change it separately if needed.
          </p>
        </Modal>
      </div>
    );
  }

  return (
    <section className="card overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h2 className="flex items-center gap-2 text-base font-bold text-ink">
          <Trophy className="size-[18px] text-green" aria-hidden /> {offer ? "Edit offer details" : "Add offer details"}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Record the offer so KARO can track its acceptance deadline for you. Accepting an offer doesn&apos;t archive the application automatically — you can do that from the workspace menu.
        </p>
      </div>
      <form onSubmit={onSubmit} className="space-y-5 p-5" noValidate>
        {error ? (
          <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
            {error}
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Offer status" htmlFor="offer-status">
            <select id="offer-status" className="input" value={offerStatus} onChange={(e) => setOfferStatus(e.target.value)}>
              {OFFER_STATUS_LIST.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Offer date" htmlFor="offer-date">
            <input id="offer-date" type="date" className="input" value={offerDate} onChange={(e) => setOfferDate(e.target.value)} />
          </Field>
          <Field label="Joining date" htmlFor="offer-joining">
            <input id="offer-joining" type="date" className="input" value={joiningDate} onChange={(e) => setJoiningDate(e.target.value)} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Position" htmlFor="offer-position">
            <input id="offer-position" className="input" value={position} onChange={(e) => setPosition(e.target.value)} placeholder="e.g. Software Engineer" maxLength={140} />
          </Field>
          <Field label="Compensation" htmlFor="offer-comp">
            <input id="offer-comp" className="input" value={compensation} onChange={(e) => setCompensation(e.target.value)} placeholder="e.g. ₹18 LPA + ₹2 LPA joining bonus" maxLength={200} />
          </Field>
        </div>

        <Field
          label={`Acceptance deadline (${tz.replace(/_/g, " ")})`}
          htmlFor="offer-deadline"
          hint="Optional. If set while status is Pending, KARO reminds you before the deadline and shows the offer as Expired once it passes."
        >
          <input id="offer-deadline" type="datetime-local" className="input" value={deadlineLocal} onChange={(e) => setDeadlineLocal(e.target.value)} />
        </Field>

        <Field label="Decision notes" htmlFor="offer-notes" hint="Questions to ask, comparisons with other offers, what you're leaning towards…">
          <textarea id="offer-notes" className="input min-h-24 resize-y" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
        </Field>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-5">
          {offer ? (
            <button type="button" className="btn-ghost mr-auto" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </button>
          ) : null}
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? <Spinner /> : <Save className="size-4" aria-hidden />} Save offer
          </button>
        </div>
        {offerStatus === "Accepted" ? (
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
            <BadgeCheck className="mt-0.5 size-3.5 shrink-0 text-green" aria-hidden /> Accepted offers can be archived from the workspace header once you&apos;re done with them.
          </p>
        ) : null}
        {offerStatus === "Pending" && deadlineLocal ? (
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
            <CalendarCheck2 className="mt-0.5 size-3.5 shrink-0 text-amber" aria-hidden /> An offer-deadline reminder is scheduled 24 hours and 1 hour before the deadline.
          </p>
        ) : null}
      </form>
    </section>
  );
}
