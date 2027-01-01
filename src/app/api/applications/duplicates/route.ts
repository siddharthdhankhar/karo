import type { NextRequest } from "next/server";
import { handle, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { checkDuplicates } from "@/lib/services/applications";
import { badRequest } from "@/lib/errors";

export async function POST(request: NextRequest) {
  return handle(async () => {
    const user = await requireApiUser();
    const body = await readJson(request);
    const companyName = typeof body.companyName === "string" ? body.companyName : "";
    const role = typeof body.role === "string" ? body.role : "";
    if (!companyName.trim()) throw badRequest("Company name is required.");
    const excludeId = typeof body.excludeId === "string" && body.excludeId ? body.excludeId : null;
    const duplicates = checkDuplicates(user.id, companyName, role, excludeId);
    const message = duplicates.length
      ? `A similar application already exists at ${duplicates[0]!.companyName} for ${duplicates[0]!.role}. You can still add this one if it's a different role or cycle.`
      : null;
    return json({ duplicates, message });
  });
}
