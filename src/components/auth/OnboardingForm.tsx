"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, BriefcaseBusiness, Check, Clock3, GraduationCap, Layers, LogOut } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Field, Spinner } from "@/components/ui";
import { api, errorMessage } from "@/lib/client";
import { cn } from "@/lib/format";

const FOCUS_OPTIONS = [
  { value: "Internship", title: "Internships", text: "Summer or winter internships, STEP-style programs.", icon: GraduationCap },
  { value: "Placement / Full-time", title: "Placements & full-time", text: "Campus placements and full-time roles.", icon: BriefcaseBusiness },
  { value: "Both", title: "Both", text: "A mix of internships and full-time opportunities.", icon: Layers },
] as const;

function timezoneList(current: string): string[] {
  let zones: string[] = [];
  try {
    const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    zones = intl.supportedValuesOf ? intl.supportedValuesOf("timeZone") : [];
  } catch {
    zones = [];
  }
  const base = ["UTC", "Asia/Kolkata", "Asia/Bengaluru", "Asia/Singapore", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "Asia/Tokyo"];
  const merged = Array.from(new Set([current, ...base, ...zones].filter(Boolean)));
  return merged.filter((zone) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(new Date());
      return true;
    } catch {
      return false;
    }
  });
}

export function OnboardingForm({ initialName, initialTimezone, initialFocus }: { initialName: string; initialTimezone: string; initialFocus: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [timezone, setTimezone] = useState(initialTimezone || "UTC");
  const [focus, setFocus] = useState<string>(initialFocus || "Both");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const zones = useMemo(() => timezoneList(timezone), [timezone]);

  useEffect(() => {
    // If the stored timezone is still the UTC default, offer the device timezone as a suggestion.
    if (initialTimezone === "UTC") {
      try {
        const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (detected && detected !== "UTC") setTimezone(detected);
      } catch {
        // keep UTC
      }
    }
  }, [initialTimezone]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await api("/api/onboarding", { body: { name, timezone, focus } });
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  async function signOut() {
    setLeaving(true);
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-5 py-6 sm:px-8 sm:py-10">
      <div className="flex items-center justify-between">
        <Logo />
        <button type="button" onClick={signOut} className="btn-ghost btn-sm" disabled={leaving}>
          <LogOut className="size-4" aria-hidden /> Sign out
        </button>
      </div>

      <form onSubmit={onSubmit} className="animate-rise mt-10 flex-1 sm:mt-16">
        <p className="text-[11px] font-bold tracking-[0.2em] text-accent uppercase">Quick setup · about 30 seconds</p>
        <h1 className="mt-2 text-[30px] leading-tight font-extrabold tracking-tight text-ink sm:text-[38px]">Let&apos;s tune KARO to how you&apos;re recruiting.</h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted">
          These three answers shape your dashboard, reminders and summaries. You can change all of them later in Settings.
        </p>

        {error ? (
          <div className="mt-6 rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
            {error}
          </div>
        ) : null}

        <div className="card mt-8 space-y-6 p-5 sm:p-7">
          <Field label="What should we call you?" htmlFor="ob-name">
            <input id="ob-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoComplete="name" />
          </Field>

          <div>
            <p className="label">What are you recruiting for?</p>
            <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Recruitment focus">
              {FOCUS_OPTIONS.map((option) => {
                const active = focus === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setFocus(option.value)}
                    className={cn(
                      "relative flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-all",
                      active ? "border-accent/60 bg-accent/8 ring-2 ring-accent/15" : "border-line bg-panel-2 hover:border-line-strong",
                    )}
                  >
                    <span className={cn("flex size-9 items-center justify-center rounded-xl border", active ? "border-accent/30 bg-accent/12 text-accent" : "border-line bg-panel text-muted")}>
                      <option.icon className="size-[18px]" aria-hidden />
                    </span>
                    <span className="text-sm font-bold text-ink">{option.title}</span>
                    <span className="text-xs leading-relaxed text-muted">{option.text}</span>
                    {active ? (
                      <span className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-accent text-accent-ink">
                        <Check className="size-3" strokeWidth={3} aria-hidden />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <Field
            label="Your timezone"
            htmlFor="ob-tz"
            hint="Deadlines, reminders and calendar days follow this timezone. We pre-selected your device timezone."
          >
            <div className="relative">
              <Clock3 className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <select id="ob-tz" className="input appearance-none pl-10" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {zones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </div>
          </Field>
        </div>

        <div className="mt-6 flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-relaxed text-faint">Everything is private to your account. KARO never messages recruiters for you.</p>
          <button type="submit" className="btn-primary px-6 py-3" disabled={saving}>
            {saving ? <Spinner /> : null}
            Enter my workspace <ArrowRight className="size-4" aria-hidden />
          </button>
        </div>
      </form>
    </div>
  );
}
