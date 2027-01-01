import type { NextRequest } from "next/server";
import { handle, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { getCalendarData } from "@/lib/services/planning";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const user = await requireApiUser();
    const sp = request.nextUrl.searchParams;
    const start = sp.get("start") ?? undefined;
    const end = sp.get("end") ?? undefined;
    return json(getCalendarData(user.id, { start, end }));
  });
}
