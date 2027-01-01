import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { registerSchema } from "@/lib/schemas";
import { applySessionCookie, getClientKey } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { createSession, registerUser } from "@/lib/services/users";
import { ApiError } from "@/lib/errors";
import { ensureNotificationPreferences } from "@/lib/core";
import { getDb } from "@/lib/db";

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const limit = rateLimit(`register:${getClientKey(request)}`, 10, 10 * 60_000);
    if (!limit.ok) throw new ApiError(429, "Too many attempts. Please wait a moment and try again.");
    const body = registerSchema.parse(await readJson(request));
    const user = registerUser({ email: body.email, password: body.password, name: body.name, timezone: body.timezone });
    const session = createSession(user.id);
    ensureNotificationPreferences(getDb(), user.id);
    const response = json({ user: session.user, needsOnboarding: !session.user.onboarded }, { status: 201 });
    applySessionCookie(response, session);
    return response;
  });
}
