import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { updateNotes } from "@/lib/services/applications";
import { badRequest } from "@/lib/errors";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await readJson(request);
    if (typeof body.notes !== "string") throw badRequest("Notes must be text.");
    updateNotes(user.id, id, body.notes);
    return json({ ok: true });
  });
}
