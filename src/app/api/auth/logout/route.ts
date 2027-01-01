import type { NextRequest } from "next/server";
import { handle, guardOrigin, json } from "@/lib/api";
import { clearSessionCookie, signOutCurrentSession } from "@/lib/session";

export async function POST(request: NextRequest) {
  return handle(() => {
    guardOrigin(request);
    signOutCurrentSession();
    const response = json({ ok: true });
    clearSessionCookie(response);
    return response;
  });
}
