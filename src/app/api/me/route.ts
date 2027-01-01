import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { profilePatchSchema } from "@/lib/schemas";
import { requireApiUser } from "@/lib/session";
import { updateProfile } from "@/lib/services/users";

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    return json({ user });
  });
}

export async function PATCH(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const body = profilePatchSchema.parse(await readJson(request));
    const updated = updateProfile(user.id, body);
    return json({ user: updated });
  });
}
