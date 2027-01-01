import type { NextRequest } from "next/server";
import { handle, guardOrigin, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { extractJdForApplication } from "@/lib/services/jd";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const result = await extractJdForApplication(user.id, id);
    return json(result);
  });
}
