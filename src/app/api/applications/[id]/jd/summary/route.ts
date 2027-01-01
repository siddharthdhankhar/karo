import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { saveJdSummary, type SaveSummaryInput } from "@/lib/services/jd";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await readJson(request);
    const jd = saveJdSummary(user.id, id, body as unknown as SaveSummaryInput);
    return json({ jd, message: "JD summary saved." });
  });
}
