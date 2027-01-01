import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getNotificationPreferences, updateNotificationPreferences } from "@/lib/services/notifications";
import { badRequest } from "@/lib/errors";

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    return json({ preferences: getNotificationPreferences(getDb(), user.id) });
  });
}

export async function PUT(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const input = body.preferences;
    if (!Array.isArray(input)) throw badRequest("Send a list of notification preferences.");
    const preferences = updateNotificationPreferences(
      getDb(),
      user.id,
      input.map((item) => ({
        type: String((item as Record<string, unknown>)?.type ?? ""),
        inApp: Boolean((item as Record<string, unknown>)?.inApp),
        browser: Boolean((item as Record<string, unknown>)?.browser),
      })),
    );
    return json({ preferences, message: "Notification preferences saved." });
  });
}
