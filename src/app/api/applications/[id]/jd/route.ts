import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { deleteJd, getJdFull, saveJdText, saveJdUrl } from "@/lib/services/jd";
import { badRequest } from "@/lib/errors";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Ctx) {
  return handle(async () => {
    const user = await requireApiUser();
    const { id } = await context.params;
    return json({ jd: getJdFull(getDb(), user.id, id) });
  });
}

export async function PUT(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await readJson(request);
    const source = body.source;
    if (source === "text") {
      if (typeof body.text !== "string") throw badRequest("Paste the job description text.");
      return json({ jd: saveJdText(user.id, id, body.text) });
    }
    if (source === "url") {
      if (typeof body.url !== "string") throw badRequest("Enter the job posting URL.");
      return json({ jd: saveJdUrl(user.id, id, body.url) });
    }
    throw badRequest("Choose a job description source: text or url.");
  });
}

export async function DELETE(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    deleteJd(user.id, id);
    return json({ ok: true, message: "Job description removed. Your application details were not changed." });
  });
}
