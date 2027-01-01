import type { NextRequest } from "next/server";
import { handle, guardOrigin, json } from "@/lib/api";
import { applySessionCookie } from "@/lib/session";
import { demoEnabled, ensureDemoUser } from "@/lib/demo";
import { createSession } from "@/lib/services/users";
import { notFound } from "@/lib/errors";

export async function POST(request: NextRequest) {
  return handle(() => {
    guardOrigin(request);
    if (!demoEnabled()) throw notFound("Demo mode is not enabled on this server.");
    const demo = ensureDemoUser();
    const session = createSession(demo.id);
    const response = json({ user: session.user, needsOnboarding: false });
    applySessionCookie(response, session);
    return response;
  });
}
