import { NextResponse, type NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { OAUTH_STATE_COOKIE, appUrl, applySessionCookie, shouldUseSecureCookies } from "@/lib/session";
import { createSession, findOrCreateGoogleUser } from "@/lib/services/users";

function fail(request: NextRequest, code: string) {
  const url = new URL("/login", appUrl(request));
  url.searchParams.set("error", code);
  const response = NextResponse.redirect(url);
  response.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}

export async function GET(request: NextRequest) {
  return handle(async () => {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) return fail(request, "google_not_configured");
    const params = request.nextUrl.searchParams;
    if (params.get("error")) return fail(request, "google_cancelled");
    const code = params.get("code");
    const state = params.get("state");
    const expectedState = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
    if (!code || !state || !expectedState || state !== expectedState) return fail(request, "google_state");

    const redirectUri = `${appUrl(request)}/api/auth/google/callback`;
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenResponse.ok) return fail(request, "google_exchange");
    const tokens = (await tokenResponse.json()) as { access_token?: string };
    if (!tokens.access_token) return fail(request, "google_exchange");

    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (!profileResponse.ok) return fail(request, "google_profile");
    const profile = (await profileResponse.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    if (!profile.sub || !profile.email) return fail(request, "google_profile");
    if (profile.email_verified === false) return fail(request, "google_unverified_email");

    const { user } = findOrCreateGoogleUser({
      googleId: profile.sub,
      email: profile.email,
      name: profile.name ?? "",
      avatarUrl: profile.picture ?? null,
    });
    const session = createSession(user.id);
    const destination = user.onboarded ? "/dashboard" : "/onboarding";
    const response = NextResponse.redirect(new URL(destination, appUrl(request)));
    response.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0, secure: shouldUseSecureCookies() });
    applySessionCookie(response, session);
    return response;
  });
}
