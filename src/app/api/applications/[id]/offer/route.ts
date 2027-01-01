import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { deleteOffer, upsertOffer, type OfferInput } from "@/lib/services/documents";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await readJson(request);
    const offer = upsertOffer(user.id, id, body as OfferInput);
    return json({ offer });
  });
}

export async function DELETE(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    deleteOffer(user.id, id);
    return json({ ok: true, message: "Offer details removed. The application status was not changed." });
  });
}
