import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { ApiError, forbidden, unauthorized } from "./errors";
import { destroySession, getUserBySessionToken, type CreatedSession } from "./services/users";
import type { User } from "./types";

export const SESSION_COOKIE = "karo_session";
export const OAUTH_STATE_COOKIE = "karo_oauth_state";

export function shouldUseSecureCookies(): boolean {
  if (process.env.KARO_COOKIE_SECURE === "true") return true;
  if (process.env.KARO_COOKIE_SECURE === "false") return false;
  return process.env.NODE_ENV === "production";
}

export function applySessionCookie(response: NextResponse, session: Pick<CreatedSession, "token" | "expiresAt">) {
  response.cookies.set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookies(),
    path: "/",
    expires: new Date(session.expiresAt),
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookies(),
    path: "/",
    expires: new Date(0),
    maxAge: 0,
  });
}

export async function getSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

export async function getCurrentUser(): Promise<User | null> {
  const token = await getSessionToken();
  if (!token) return null;
  return getUserBySessionToken(token);
}

export async function requireApiUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw unauthorized();
  return user;
}

export async function signOutCurrentSession() {
  const token = await getSessionToken();
  destroySession(token);
}

/**
 * Client identity for rate limiting. Forwarding headers are client-controlled unless a reverse
 * proxy overwrites them, so they are only trusted when KARO_TRUST_PROXY=true. Without a trusted
 * proxy every caller shares one bucket rather than letting a spoofed header mint a fresh one.
 */
export function getClientKey(request: NextRequest): string {
  if (process.env.KARO_TRUST_PROXY !== "true") return "local";
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first;
  return request.headers.get("x-real-ip")?.trim() || "local";
}

/**
 * CSRF defence in depth for cookie-authenticated mutations: when a browser
 * sends an Origin header it must match the host serving the API.
 */
export function assertSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") {
    if (origin === "null") throw forbidden("Cross-origin request blocked.");
    return;
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw forbidden("Cross-origin request blocked.");
  }
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host");
  if (!host || originHost !== host) throw forbidden("Cross-origin request blocked.");
}

export function appUrl(request?: NextRequest): string {
  const configured = process.env.KARO_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const production = process.env.NODE_ENV === "production";
  const trustProxy = process.env.KARO_TRUST_PROXY === "true";
  // Absolute links (password reset, OAuth redirects) must never be derived from an untrusted
  // Host header in production: a spoofed Host could point a reset email at another domain.
  if (request && (!production || trustProxy)) {
    const proto = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(":", "");
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
    return `${proto}://${host}`;
  }
  if (production) {
    throw new ApiError(500, "KARO_APP_URL is not configured on this server.", { code: "APP_URL_NOT_CONFIGURED" });
  }
  return "http://localhost:3000";
}
