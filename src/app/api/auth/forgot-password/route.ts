import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { forgotPasswordSchema } from "@/lib/schemas";
import { appUrl, getClientKey } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { createPasswordReset } from "@/lib/services/users";
import { sendPasswordResetEmail } from "@/lib/email";
import { ApiError } from "@/lib/errors";

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const limit = rateLimit(`forgot:${getClientKey(request)}`, 6, 15 * 60_000);
    if (!limit.ok) throw new ApiError(429, "Too many reset requests. Please wait a few minutes and try again.");
    const body = forgotPasswordSchema.parse(await readJson(request));
    const created = createPasswordReset(body.email);
    let resetUrl: string | undefined;
    let showLink = false;
    if (created) {
      resetUrl = `${appUrl(request)}/reset-password?token=${created.token}`;
      const delivery = await sendPasswordResetEmail(created.user.email, resetUrl);
      showLink = !delivery.delivered && process.env.KARO_SHOW_RESET_LINK === "true" && process.env.NODE_ENV !== "production";
    }
    // Always the same response shape so account existence is not revealed.
    return json({
      message: "If an account exists for that email, we've sent password reset instructions. The link expires in one hour.",
      ...(showLink && resetUrl ? { devResetUrl: resetUrl } : {}),
    });
  });
}
