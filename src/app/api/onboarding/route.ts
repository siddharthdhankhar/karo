import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { onboardingSchema } from "@/lib/schemas";
import { requireApiUser } from "@/lib/session";
import { updateProfile } from "@/lib/services/users";

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const body = onboardingSchema.parse(await readJson(request));
    const updated = updateProfile(user.id, {
      name: body.name,
      timezone: body.timezone,
      focus: body.focus,
      onboarded: true,
    });
    return json({ user: updated });
  });
}
