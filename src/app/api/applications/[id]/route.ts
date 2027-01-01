import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import {
  getApplicationDetail,
  softDeleteApplication,
  updateApplication,
  type ApplicationInput,
} from "@/lib/services/applications";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Ctx) {
  return handle(async () => {
    const user = await requireApiUser();
    const { id } = await context.params;
    return json({ application: getApplicationDetail(user.id, id) });
  });
}

export async function PATCH(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await readJson(request);
    const application = updateApplication(user.id, id, body as ApplicationInput);
    return json({ application });
  });
}

export async function DELETE(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    softDeleteApplication(user.id, id);
    return json({ ok: true, message: "Moved to Trash. It will be permanently removed after 30 days." });
  });
}
