import type { NextRequest } from "next/server";
import { handle, guardOrigin, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { permanentlyDeleteApplication, restoreApplication } from "@/lib/services/applications";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const application = restoreApplication(user.id, id);
    return json({ application, message: "Application restored." });
  });
}

export async function DELETE(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    permanentlyDeleteApplication(user.id, id);
    return json({ ok: true, message: "Application permanently deleted." });
  });
}
