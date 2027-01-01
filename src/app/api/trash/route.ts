import type { NextRequest } from "next/server";
import { handle, guardOrigin, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { emptyTrash, getTrashApplications, purgeExpiredTrash } from "@/lib/services/applications";

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    const purged = purgeExpiredTrash(user.id);
    return json({ applications: getTrashApplications(user.id), purged });
  });
}

export async function DELETE(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const count = emptyTrash(user.id);
    return json({ ok: true, deleted: count, message: `Permanently deleted ${count} item${count === 1 ? "" : "s"}.` });
  });
}
