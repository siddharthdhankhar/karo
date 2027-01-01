import type { NextRequest } from "next/server";
import { handle, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { listNotifications } from "@/lib/services/notifications";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const user = await requireApiUser();
    const sp = request.nextUrl.searchParams;
    const browser = sp.get("browser") === "1";
    const since = sp.get("since") ?? undefined;
    const unread = sp.get("unread") === "1";
    return json(listNotifications(getDb(), user.id, { browser, since, unread, sweep: !browser }));
  });
}
