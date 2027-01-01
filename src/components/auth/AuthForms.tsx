"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { Field, Spinner } from "@/components/ui";

type Mode = "login" | "register" | "forgot" | "reset";

const GOOGLE_ERRORS: Record<string, string> = {
  google_not_configured: "Google sign-in isn't configured on this server. Use email and password instead.",
  google_cancelled: "Google sign-in was cancelled.",
  google_state: "Google sign-in expired. Please try again.",
  google_exchange: "Google sign-in failed while verifying your account. Please try again.",
  google_profile: "Google didn't share your profile details. Please try again.",
  google_unverified_email: "Your Google email isn't verified, so it can't be used to sign in.",
};

export function AuthForms({ mode, demoEnabled = false, googleEnabled = false }: { mode: Mode; demoEnabled?: boolean; googleEnabled?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [timezone, setTimezone] = useState("UTC");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [devResetUrl, setDevResetUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"form" | "demo" | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    try {
      setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    } catch {
      setTimezone("UTC");
    }
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("error");
    if (oauthError) setError(GOOGLE_ERRORS[oauthError] ?? "Sign-in failed. Please try again.");
    if (params.get("reset") === "1") setInfo("Your password was updated. Sign in with your new password.");
    if (params.get("registered") === "1") setInfo("Account created. Sign in to continue.");
    if (params.get("token")) setToken(params.get("token") ?? "");
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);
    setDevResetUrl(null);
    setBusy("form");
    try {
      if (mode === "login") {
        const data = await api<{ needsOnboarding: boolean }>("/api/auth/login", { body: { email, password } });
        router.replace(data.needsOnboarding ? "/onboarding" : "/dashboard");
        router.refresh();
        return;
      }
      if (mode === "register") {
        if (password.length < 8) throw new Error("Password must be at least 8 characters.");
        await api("/api/auth/register", { body: { name, email, password, timezone } });
        router.replace("/onboarding");
        router.refresh();
        return;
      }
      if (mode === "forgot") {
        const data = await api<{ message: string; devResetUrl?: string }>("/api/auth/forgot-password", { body: { email } });
        setInfo(data.message);
        if (data.devResetUrl) setDevResetUrl(data.devResetUrl);
        return;
      }
      if (mode === "reset") {
        if (!token) throw new Error("This reset link is missing its token. Request a new link from the forgot-password page.");
        if (password.length < 8) throw new Error("Password must be at least 8 characters.");
        if (password !== confirm) throw new Error("The two passwords don't match.");
        await api("/api/auth/reset-password", { body: { token, password } });
        setDone(true);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function onDemo() {
    setError(null);
    setBusy("demo");
    try {
      await api("/api/auth/demo", { method: "POST" });
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  }

  const heading =
    mode === "login" ? "Welcome back" : mode === "register" ? "Create your workspace" : mode === "forgot" ? "Forgot your password?" : "Choose a new password";
  const sub =
    mode === "login"
      ? "Sign in to see what's happening with your applications and what needs attention next."
      : mode === "register"
        ? "One account for every application, round, deadline and offer. Free to start."
        : mode === "forgot"
          ? "Enter your account email and we'll send a one-time link to reset your password."
          : "Pick a strong password of at least 8 characters. You'll be signed out everywhere else.";

  if (mode === "reset" && done) {
    return (
      <div className="animate-rise">
        <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border border-green/30 bg-green/10 text-green">
          <ShieldCheck className="size-6" aria-hidden />
        </div>
        <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-ink">Password updated</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">Your password has been changed and previous sessions were signed out. Sign in with your new password to continue.</p>
        <Link href="/login?reset=1" className="btn-primary mt-7 w-full">
          Go to sign in <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    );
  }

  return (
    <div className="animate-rise">
      <p className="mb-2 text-[11px] font-bold tracking-[0.2em] text-accent uppercase">
        {mode === "login" ? "Sign in" : mode === "register" ? "Get started" : mode === "forgot" ? "Account recovery" : "Reset password"}
      </p>
      <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-ink sm:text-[32px]">{heading}</h1>
      <p className="mt-2.5 text-sm leading-relaxed text-muted">{sub}</p>

      {info ? (
        <div className="mt-5 rounded-xl border border-green/25 bg-green/8 px-4 py-3 text-sm leading-relaxed text-green" role="status">
          {info}
        </div>
      ) : null}
      {error ? (
        <div className="mt-5 rounded-xl border border-red/25 bg-red/8 px-4 py-3 text-sm leading-relaxed text-red" role="alert">
          {error}
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
        {mode === "register" ? (
          <Field label="Full name" htmlFor="auth-name">
            <input id="auth-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Aarav Mehta" required maxLength={80} />
          </Field>
        ) : null}

        {mode !== "reset" ? (
          <Field label="Email" htmlFor="auth-email">
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <input
                id="auth-email"
                type="email"
                className="input pl-10"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="you@example.com"
                required
                maxLength={254}
              />
            </div>
          </Field>
        ) : null}

        {mode !== "forgot" ? (
          <Field label={mode === "reset" ? "New password" : "Password"} htmlFor="auth-password" hint={mode === "register" || mode === "reset" ? "At least 8 characters." : undefined}>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                className="input pr-11"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                placeholder={mode === "login" ? "Your password" : "At least 8 characters"}
                required
                maxLength={128}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1.5 text-faint hover:text-ink"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>
        ) : null}

        {mode === "reset" ? (
          <Field label="Confirm new password" htmlFor="auth-confirm">
            <input
              id="auth-confirm"
              type={showPassword ? "text" : "password"}
              className="input"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              placeholder="Type it once more"
              required
              maxLength={128}
            />
          </Field>
        ) : null}

        {mode === "login" ? (
          <div className="flex justify-end">
            <Link href="/forgot-password" className="text-[13px] font-semibold text-accent hover:underline">
              Forgot password?
            </Link>
          </div>
        ) : null}

        <button type="submit" className="btn-primary w-full py-3" disabled={busy !== null}>
          {busy === "form" ? <Spinner /> : null}
          {mode === "login" ? "Sign in" : mode === "register" ? "Create account" : mode === "forgot" ? "Send reset link" : "Update password"}
          {busy !== "form" ? <ArrowRight className="size-4" aria-hidden /> : null}
        </button>
      </form>

      {mode === "forgot" && devResetUrl ? (
        <div className="mt-4 rounded-xl border border-accent/25 bg-accent/8 px-4 py-3 text-sm leading-relaxed text-ink">
          <p className="font-semibold text-accent">Development mode: email delivery isn&apos;t configured.</p>
          <p className="mt-1 text-muted">Open your one-time reset link directly:</p>
          <a href={devResetUrl} className="link mt-1.5 inline-block font-semibold break-all">
            {devResetUrl}
          </a>
        </div>
      ) : null}

      {mode === "login" || mode === "register" ? (
        <>
          {googleEnabled ? (
            <>
              <div className="my-6 flex items-center gap-3 text-[11px] font-bold tracking-[0.16em] text-faint uppercase">
                <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
              </div>
              <a href="/api/auth/google" className="btn-secondary w-full py-3">
                <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
                  <path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.43.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84Z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z" />
                </svg>
                Continue with Google
              </a>
            </>
          ) : null}

          {demoEnabled ? (
            <div className="mt-5 rounded-2xl border border-line bg-panel/70 p-4">
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/8 text-accent">
                  <Sparkles className="size-4" aria-hidden />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink">Explore the demo workspace</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">A seeded account with realistic applications, rounds and an offer. Changes stay in this local database.</p>
                </div>
              </div>
              <button type="button" onClick={onDemo} className="btn-secondary mt-3 w-full" disabled={busy !== null}>
                {busy === "demo" ? <Spinner /> : null}
                Open demo workspace
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      <p className="mt-7 text-center text-sm text-muted">
        {mode === "login" ? (
          <>
            New to KARO?{" "}
            <Link href="/register" className="link font-semibold">
              Create an account
            </Link>
          </>
        ) : mode === "register" ? (
          <>
            Already have an account?{" "}
            <Link href="/login" className="link font-semibold">
              Sign in
            </Link>
          </>
        ) : (
          <>
            Remembered it?{" "}
            <Link href="/login" className="link font-semibold">
              Back to sign in
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
