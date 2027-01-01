import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { completeRound, type CompleteRoundInput } from "@/lib/services/events";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await readJson(request);
    const rounds = completeRound(user.id, id, body as unknown as CompleteRoundInput);
    return json({ rounds });
  });
}
