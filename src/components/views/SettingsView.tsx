"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  BellRing,
  Check,
  Download,
  KeyRound,
  Lock,
  MonitorSmartphone,
  Save,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { cn } from "@/lib/format";
import type { NotificationPreferenceItem, User } from "@/lib/types";
import { Badge, ErrorNote, Field, PageHeader, PageLoader, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/AppShell";

function timezoneList(current: string): string[] {
  let zones: string[] = [];
  try {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
    zones = intl.supportedValuesOf ? intl.supportedValuesOf("timeZone") : [];
  } catch {
    zones = [];
  }
  const base = [
    "UTC",
    "Asia/Kolkata",
    "Asia/Singapore",
    "Asia/Tokyo",
    "Asia/Dubai",
    "Europe/London",
    "Europe/Berlin",
    "Europe/Paris",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "America/Toronto",
    "Australia/Sydney",
    "Pacific/Auckland",
  ];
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

function browserPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

export function SettingsView() {
  const initialUser = useUser();
  const router = useRouter();
  const { toast } = useToast();

  // Profile
  const [user, setUser] = useState<User>(initialUser);
  const [name, setName] = useState(initialUser.name);
  const [timezone, setTimezone] = useState(initialUser.timezone);
  const [focus, setFocus] = useState(initialUser.focus);
  const [followUpDays, setFollowUpDays] = useState(String(initialUser.followUpDays));
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const zones = useMemo(() => timezoneList(timezone), [timezone]);

  // Password
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Notification preferences
  const [prefs, setPrefs] = useState<NotificationPreferenceItem[] | null>(null);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [prefsDirty, setPrefsDirty] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [requestingPermission, setRequestingPermission] = useState(false);
  const notificationsSection = useRef<HTMLElement>(null);

  useEffect(() => {
    setPermission(browserPermission());
    const sync = () => setPermission(browserPermission());
    window.addEventListener("karo:browser-notifications-changed", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("karo:browser-notifications-changed", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);

  useEffect(() => {
    if (window.location.hash === "#notifications") {
      window.setTimeout(() => notificationsSection.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    }
  }, []);

  const loadPrefs = useCallback(async () => {
    setPrefsError(null);
    try {
      const result = await api<{ preferences: NotificationPreferenceItem[] }>("/api/notifications/preferences");
      setPrefs(result.preferences);
      setPrefsDirty(false);
    } catch (err) {
      setPrefsError(errorMessage(err));
      setPrefs((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    loadPrefs();
  }, [loadPrefs]);

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setProfileError(null);
    if (!name.trim()) {
      setProfileError("Enter your name.");
      return;
    }
    const days = Number(followUpDays);
    if (!Number.isInteger(days) || days < 1 || days > 60) {
      setProfileError("Follow-up window must be a whole number between 1 and 60 days.");
      return;
    }
    setSavingProfile(true);
    try {
      const result = await api<{ user: User }>("/api/me", {
        method: "PATCH",
        body: { name: name.trim(), timezone, focus, followUpDays: days },
      });
      setUser(result.user);
      setName(result.user.name);
      setTimezone(result.user.timezone);
      toast("Profile saved. Your dashboard and reminders now use these settings.");
      router.refresh();
    } catch (err) {
      setProfileError(errorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    if (user.hasPassword && !currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("The two new passwords don't match.");
      return;
    }
    setSavingPassword(true);
    try {
      await api("/api/me/password", {
        method: "POST",
        body: { currentPassword: user.hasPassword ? currentPassword : null, newPassword },
      });
      toast(user.hasPassword ? "Password updated." : "Password set. You can now sign in with email and password too.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setUser((prev) => ({ ...prev, hasPassword: true }));
    } catch (err) {
      setPasswordError(errorMessage(err));
    } finally {
      setSavingPassword(false);
    }
  }

  function togglePref(type: string, field: "inApp" | "browser") {
    setPrefs((prev) => (prev ? prev.map((item) => (item.type === type ? { ...item, [field]: !item[field] } : item)) : prev));
    setPrefsDirty(true);
  }

  async function savePrefs() {
    if (!prefs) return;
    setPrefsError(null);
    setSavingPrefs(true);
    try {
      const result = await api<{ preferences: NotificationPreferenceItem[] }>("/api/notifications/preferences", {
        method: "PUT",
        body: { preferences: prefs.map((p) => ({ type: p.type, inApp: p.inApp, browser: p.browser })) },
      });
      setPrefs(result.preferences);
      setPrefsDirty(false);
      toast("Notification preferences saved.");
    } catch (err) {
      setPrefsError(errorMessage(err));
    } finally {
      setSavingPrefs(false);
    }
  }

  async function askBrowserPermission() {
    if (permission === "unsupported") return;
    setRequestingPermission(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      window.dispatchEvent(new Event("karo:browser-notifications-changed"));
      if (result === "granted") {
        toast("Browser notifications enabled for this device.");
      } else if (result === "denied") {
        toast("Browser notifications are blocked. You can allow them in your browser's site settings.", "info");
      }
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setRequestingPermission(false);
    }
  }

  function sendTest() {
    if (permission !== "granted") return;
    try {
      new Notification("KARO test notification", {
        body: "Browser notifications are ready. KARO will nudge you before your scheduled rounds and deadlines.",
      });
      toast("Test notification sent.");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  const browserOnCount = prefs?.filter((p) => p.browser).length ?? 0;

  return (
    <div className="animate-rise">
      <PageHeader
        title="Settings"
        subtitle="Your profile, timezone, password, notification preferences and data export — all in one place."
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="space-y-5">
          {/* Profile */}
          <section className="card overflow-hidden">
            <div className="border-b border-line px-5 py-4">
              <h2 className="flex items-center gap-2 text-base font-bold text-ink">
                <UserRound className="size-[18px] text-accent" aria-hidden /> Profile &amp; timezone
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">Deadlines, calendar days, reminders and summaries all follow your timezone.</p>
            </div>
            <form onSubmit={saveProfile} className="space-y-4 p-5" noValidate>
              {profileError ? (
                <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
                  {profileError}
                </div>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" htmlFor="set-name">
                  <input id="set-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" required />
                </Field>
                <Field label="Email" htmlFor="set-email" hint="Email is used for sign-in and can't be changed here.">
                  <input id="set-email" className="input opacity-70" value={user.email} readOnly disabled />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Timezone" htmlFor="set-tz">
                  <select id="set-tz" className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                    {zones.map((zone) => (
                      <option key={zone} value={zone}>
                        {zone.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Primary focus" htmlFor="set-focus">
                  <select id="set-focus" className="input" value={focus} onChange={(e) => setFocus(e.target.value)}>
                    <option value="Internship">Internship</option>
                    <option value="Placement / Full-time">Placement / Full-time</option>
                    <option value="Both">Both</option>
                  </select>
                </Field>
              </div>
              <Field
                label="Follow-up window (days)"
                htmlFor="set-followup"
                hint="If an active application has no activity for this many days, KARO adds a follow-up suggestion and reminder. It never contacts anyone for you."
              >
                <input
                  id="set-followup"
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  className="input w-32"
                  value={followUpDays}
                  onChange={(e) => setFollowUpDays(e.target.value)}
                />
              </Field>
              <div className="flex items-center justify-end gap-3 border-t border-line pt-4">
                <button type="submit" className="btn-primary" disabled={savingProfile}>
                  {savingProfile ? <Spinner /> : <Save className="size-4" aria-hidden />} Save profile
                </button>
              </div>
            </form>
          </section>

          {/* Notification preferences */}
          <section ref={notificationsSection} id="notifications" className="card scroll-mt-24 overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-ink">
                  <BellRing className="size-[18px] text-accent" aria-hidden /> Notifications
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Choose what shows up in KARO and what can also appear as a browser notification while KARO is open in a tab.
                </p>
              </div>
              <button type="button" onClick={savePrefs} className="btn-primary btn-sm shrink-0" disabled={!prefsDirty || savingPrefs || !prefs}>
                {savingPrefs ? <Spinner /> : <Save className="size-3.5" aria-hidden />} Save preferences
              </button>
            </div>

            <div className="border-b border-line bg-panel-2/40 px-5 py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      Browser notifications{" "}
                      <Badge tone={permission === "granted" ? "green" : permission === "denied" ? "red" : permission === "unsupported" ? "muted" : "amber"} className="ml-1 align-middle">
                        {permission === "granted" ? "Allowed" : permission === "denied" ? "Blocked" : permission === "unsupported" ? "Unsupported" : "Not enabled"}
                      </Badge>
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      {browserOnCount} notification type{browserOnCount === 1 ? "" : "s"} currently set to deliver in the browser.{" "}
                      {permission === "unsupported"
                        ? "This browser doesn't support notifications."
                        : permission === "denied"
                          ? "Your browser is blocking notifications for this site. Allow them in the site settings, then return here."
                          : permission === "granted"
                            ? "KARO checks for new reminders about once a minute while a tab is open."
                            : "Allow notifications to receive reminders on this device."}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {permission !== "granted" && permission !== "unsupported" && permission !== "denied" ? (
                    <button type="button" onClick={askBrowserPermission} className="btn-secondary btn-sm" disabled={requestingPermission}>
                      {requestingPermission ? <Spinner /> : <BellRing className="size-3.5" aria-hidden />} Enable browser notifications
                    </button>
                  ) : null}
                  {permission === "granted" ? (
                    <button type="button" onClick={sendTest} className="btn-secondary btn-sm">
                      Send test
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {prefsError ? (
              <div className="px-5 pt-4">
                <ErrorNote message={prefsError} onRetry={loadPrefs} />
              </div>
            ) : null}

            {prefs === null ? (
              <div className="p-5">
                <PageLoader label="Loading preferences…" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-[11px] font-bold tracking-[0.12em] text-faint uppercase">
                      <th className="px-5 py-3 font-bold">Notification</th>
                      <th className="w-20 px-3 py-3 text-center font-bold">In app</th>
                      <th className="w-20 px-5 py-3 text-center font-bold">Browser</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {prefs.map((pref) => (
                      <tr key={pref.type} className="align-top">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-ink">{pref.label}</p>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted">{pref.description}</p>
                        </td>
                        <td className="px-3 py-3.5 text-center">
                          <label className="inline-flex cursor-pointer items-center justify-center p-1">
                            <input
                              type="checkbox"
                              className="size-4 accent-[#c7e66b]"
                              checked={pref.inApp}
                              onChange={() => togglePref(pref.type, "inApp")}
                              aria-label={`${pref.label}: show in app`}
                            />
                          </label>
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          <label className="inline-flex cursor-pointer items-center justify-center p-1">
                            <input
                              type="checkbox"
                              className="size-4 accent-[#c7e66b]"
                              checked={pref.browser}
                              onChange={() => togglePref(pref.type, "browser")}
                              aria-label={`${pref.label}: deliver as browser notification`}
                            />
                          </label>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="border-t border-line px-5 py-3 text-xs leading-relaxed text-faint">
              Turning a type off hides it from KARO and stops browser delivery; it never deletes existing notifications. Reminders are never sent by email in this version — email is only used for password resets when the server has a provider configured.
            </p>
          </section>
        </div>

        <div className="space-y-5">
          {/* Password */}
          <section className="card overflow-hidden">
            <div className="border-b border-line px-5 py-4">
              <h2 className="flex items-center gap-2 text-base font-bold text-ink">
                <KeyRound className="size-[18px] text-accent" aria-hidden /> Password
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                {user.hasPassword
                  ? "Change the password you use to sign in with email."
                  : "You signed up with Google. Set a password to also sign in with email."}
              </p>
            </div>
            <form onSubmit={savePassword} className="space-y-4 p-5" noValidate>
              {passwordError ? (
                <div className="rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm text-red" role="alert">
                  {passwordError}
                </div>
              ) : null}
              {user.hasPassword ? (
                <Field label="Current password" htmlFor="pw-current">
                  <input
                    id="pw-current"
                    type="password"
                    className="input"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    maxLength={128}
                  />
                </Field>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="New password" htmlFor="pw-new" hint="At least 8 characters.">
                  <input
                    id="pw-new"
                    type="password"
                    className="input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    maxLength={128}
                  />
                </Field>
                <Field label="Confirm new password" htmlFor="pw-confirm">
                  <input
                    id="pw-confirm"
                    type="password"
                    className="input"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    maxLength={128}
                  />
                </Field>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
                <span className="inline-flex items-center gap-1.5 text-xs text-faint">
                  <Lock className="size-3.5" aria-hidden /> Stored hashed with scrypt
                </span>
                <button type="submit" className="btn-primary" disabled={savingPassword}>
                  {savingPassword ? <Spinner /> : <KeyRound className="size-4" aria-hidden />} {user.hasPassword ? "Update password" : "Set password"}
                </button>
              </div>
            </form>
          </section>

          {/* Data export */}
          <section className="card overflow-hidden">
            <div className="border-b border-line px-5 py-4">
              <h2 className="flex items-center gap-2 text-base font-bold text-ink">
                <Download className="size-[18px] text-accent" aria-hidden /> Export your data
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">Take a copy of everything in your workspace. Exports include active, archived and trashed applications.</p>
            </div>
            <div className="space-y-4 p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <a href="/api/export?format=json" className="btn-secondary justify-start" download>
                  <Download className="size-4" aria-hidden /> Download JSON
                </a>
                <a href="/api/export?format=csv" className="btn-secondary justify-start" download>
                  <Download className="size-4" aria-hidden /> Download CSV
                </a>
              </div>
              <p className="text-xs leading-relaxed text-muted">
                JSON contains your full structured workspace — applications, rounds, events, notes, resumes, documents and activity. CSV is a flat spreadsheet of applications for quick analysis. Uploaded files themselves are not bundled into the JSON; download them from their applications.
              </p>
              <div className="flex items-start gap-2.5 rounded-xl border border-line bg-panel-2/60 px-4 py-3 text-xs leading-relaxed text-muted">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                <p>Exports are generated on demand for your account only. Links are never scraped, original job descriptions are preserved exactly as saved, and AI extraction never changes your data without your review.</p>
              </div>
            </div>
          </section>

          {/* Shortcuts / about */}
          <section className="card p-5">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Sparkles className="size-[18px] text-accent" aria-hidden /> A few things to know
            </h2>
            <ul className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-muted">
              <li className="flex gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                Press <span className="kbd mx-1">/</span> anywhere to jump to search.
              </li>
              <li className="flex gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                Completing a round can immediately hand off to the next one and updates the application status.
              </li>
              <li className="flex gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                Trashed applications are kept for 30 days, then permanently deleted.
              </li>
              <li className="flex gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                Accepted offers can be archived from the application workspace once you&apos;re done celebrating.
              </li>
            </ul>
            <p className="mt-4 text-xs text-faint">
              Account created {new Date(user.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
