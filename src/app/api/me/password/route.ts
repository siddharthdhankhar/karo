import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { changePasswordSchema } from "@/lib/schemas";
import { getSessionToken, requireApiUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { changePassword } from "@/lib/services/users";

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const body = changePasswordSchema.parse(await readJson(request));
    const token = await getSessionToken();
    // Keep the current session signed in; every other session for this account is revoked.
    changePassword(user.id, body.currentPassword ?? null, body.newPassword, getDb(), token);
    return json({ ok: true, message: "Password updated. Other devices have been signed out." });
  });
}
