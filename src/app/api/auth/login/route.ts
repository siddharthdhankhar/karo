import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { loginSchema } from "@/lib/schemas";
import { applySessionCookie, getClientKey } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { authenticateWithPassword, createSession, normalizeEmail } from "@/lib/services/users";
import { ApiError } from "@/lib/errors";

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const body = loginSchema.parse(await readJson(request));
    const email = normalizeEmail(body.email);
    const limit = rateLimit(`login:${getClientKey(request)}:${email}`, 8, 5 * 60_000);
    if (!limit.ok) throw new ApiError(429, `Too many sign-in attempts. Try again in ${limit.retryAfterSeconds} seconds.`);
    const user = authenticateWithPassword(email, body.password);
    if (!user) throw new ApiError(401, "That email and password combination doesn't match an account.", { code: "INVALID_CREDENTIALS" });
    const session = createSession(user.id);
    const response = json({ user: session.user, needsOnboarding: !session.user.onboarded });
    applySessionCookie(response, session);
    return response;
  });
}
