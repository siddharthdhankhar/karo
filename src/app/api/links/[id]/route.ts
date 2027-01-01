import type { NextRequest } from "next/server";
import { handle, guardOrigin, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { deleteLink } from "@/lib/services/documents";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    deleteLink(user.id, id);
    return json({ ok: true, message: "Link removed." });
  });
}
