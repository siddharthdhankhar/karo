import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { markNotificationsRead } from "@/lib/services/notifications";

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string") : undefined;
    const updated = markNotificationsRead(getDb(), user.id, { ids, all: body.all === true });
    return json({ ok: true, updated });
  });
}
