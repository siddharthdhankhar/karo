import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { deleteRound, updateRound, type RoundUpdateInput } from "@/lib/services/events";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await readJson(request);
    const round = updateRound(user.id, id, body as RoundUpdateInput);
    return json({ round });
  });
}

export async function DELETE(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const result = deleteRound(user.id, id);
    return json({ ok: true, ...result, message: result.keptEvent ? "Round removed. Its calendar event was kept." : "Round removed." });
  });
}
