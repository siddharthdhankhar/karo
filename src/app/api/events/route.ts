import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { createEvent, MANUAL_EVENT_TYPES, type EventCreateInput } from "@/lib/services/events";

export async function GET() {
  return handle(async () => {
    await requireApiUser();
    return json({ eventTypes: MANUAL_EVENT_TYPES });
  });
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const event = createEvent(user.id, body as unknown as EventCreateInput);
    return json({ event }, { status: 201 });
  });
}
