import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { resetPasswordSchema } from "@/lib/schemas";
import { getClientKey } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { resetPasswordWithToken } from "@/lib/services/users";
import { ApiError } from "@/lib/errors";

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const limit = rateLimit(`reset:${getClientKey(request)}`, 10, 10 * 60_000);
    if (!limit.ok) throw new ApiError(429, "Too many attempts. Please wait a moment and try again.");
    const body = resetPasswordSchema.parse(await readJson(request));
    const user = resetPasswordWithToken(body.token, body.password);
    return json({ ok: true, email: user.email, message: "Your password has been updated. Sign in with your new password." });
  });
}
