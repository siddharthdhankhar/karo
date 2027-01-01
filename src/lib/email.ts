export interface EmailResult {
  delivered: boolean;
  provider: "resend" | "none";
  error?: string;
}

/**
 * Sends transactional email through Resend when configured. Without a provider
 * KARO never pretends an email was delivered; callers show a reset link only in
 * explicitly-enabled development/demo mode.
 */
export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<EmailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    console.info(`[karo] Password reset link for ${to}: ${resetUrl}`);
    return { delivered: false, provider: "none" };
  }
  const from = process.env.KARO_EMAIL_FROM?.trim() || "KARO <onboarding@resend.dev>";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "Reset your KARO password",
        text: [
          "Someone asked to reset the password for your KARO account.",
          "",
          `Open this link within the next hour to choose a new password:`,
          resetUrl,
          "",
          "If this wasn't you, you can safely ignore this email. Your password has not changed.",
        ].join("\n"),
        html: `
          <div style="background:#0b0d0c;color:#eef2ea;font-family:Arial,sans-serif;padding:32px">
            <div style="max-width:520px;margin:0 auto;background:#121613;border:1px solid #242b25;border-radius:14px;padding:28px">
              <p style="margin:0 0 20px;font-size:13px;letter-spacing:0.18em;color:#c7e66b;font-weight:700">KARO</p>
              <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">Reset your password</h1>
              <p style="margin:0 0 20px;color:#b6c0b3;line-height:1.6">Someone asked to reset the password for your KARO account. This link is valid for one hour and can be used once.</p>
              <a href="${resetUrl}" style="display:inline-block;background:#c7e66b;color:#11160a;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:10px">Choose a new password</a>
              <p style="margin:22px 0 0;color:#7d887b;font-size:13px;line-height:1.6">If you didn't request this, ignore this email. Your password has not changed.</p>
            </div>
          </div>`,
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("[karo] Resend email failed:", response.status, detail.slice(0, 300));
      return { delivered: false, provider: "resend", error: "The email provider rejected the message." };
    }
    return { delivered: true, provider: "resend" };
  } catch (error) {
    console.error("[karo] Resend email request failed:", error);
    return { delivered: false, provider: "resend", error: "The email provider could not be reached." };
  }
}
