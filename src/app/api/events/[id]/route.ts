import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { deleteEvent, updateEvent, type EventUpdateInput } from "@/lib/services/events";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await readJson(request);
    const event = updateEvent(user.id, id, body as EventUpdateInput);
    return json({ event });
  });
}

export async function DELETE(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    deleteEvent(user.id, id);
    return json({ ok: true, message: "Event deleted." });
  });
}
