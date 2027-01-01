import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { archiveApplication, unarchiveApplication } from "@/lib/services/applications";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    // The body is optional ({ undo: true } restores from the archive); an empty body means archive.
    const body = await readJson(request).catch((): Record<string, unknown> => ({}));
    const application = body.undo ? unarchiveApplication(user.id, id) : archiveApplication(user.id, id);
    return json({ application });
  });
}
