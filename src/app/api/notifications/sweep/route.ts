import type { NextRequest } from "next/server";
import { handle, guardOrigin, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { runReminderSweep } from "@/lib/services/notifications";

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const result = runReminderSweep(getDb(), new Date(), user.id);
    return json({ ok: true, ...result });
  });
}
