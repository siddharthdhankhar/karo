import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { OAUTH_STATE_COOKIE, appUrl, shouldUseSecureCookies } from "@/lib/session";
import { handle } from "@/lib/api";

export async function GET(request: NextRequest) {
  return handle(() => {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      const url = new URL("/login", appUrl(request));
      url.searchParams.set("error", "google_not_configured");
      return NextResponse.redirect(url);
    }
    const state = randomBytes(24).toString("hex");
    const redirectUri = `${appUrl(request)}/api/auth/google/callback`;
    const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authorize.searchParams.set("client_id", clientId);
    authorize.searchParams.set("redirect_uri", redirectUri);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("scope", "openid email profile");
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("prompt", "select_account");
    const response = NextResponse.redirect(authorize);
    response.cookies.set(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: shouldUseSecureCookies(),
      path: "/",
      maxAge: 10 * 60,
    });
    return response;
  });
}
