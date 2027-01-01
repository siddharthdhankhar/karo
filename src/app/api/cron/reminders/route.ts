import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { handle, json } from "@/lib/api";
import { getDb } from "@/lib/db";
import { runReminderSweep } from "@/lib/services/notifications";
import { ApiError } from "@/lib/errors";

/**
 * Optional external scheduler hook. In-process reminders are materialised lazily whenever a
 * user opens their dashboard or notifications, so this endpoint is only needed for
 * serverless deployments where nobody may have a tab open when a reminder falls due.
 *
 * Auth: `Authorization: Bearer <KARO_CRON_SECRET>` only. The secret is never accepted in the
 * query string, where it would leak into proxy logs, browser history and referrers. Secrets
 * shorter than 24 characters are treated as not configured, so the route stays hidden.
 */
const MIN_SECRET_LENGTH = 24;

function authorize(request: NextRequest) {
  const expected = process.env.KARO_CRON_SECRET?.trim();
  if (!expected || expected.length < MIN_SECRET_LENGTH) throw new ApiError(404, "Not found.");
  const header = request.headers.get("authorization")?.trim() ?? "";
  const match = /^Bearer[ \t]+(\S+)$/i.exec(header);
  const provided = match?.[1];
  if (!provided) throw new ApiError(401, "Missing cron secret.");
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ApiError(401, "Invalid cron secret.");
}

export async function POST(request: NextRequest) {
  return handle(() => {
    authorize(request);
    const result = runReminderSweep(getDb(), new Date());
    return json({ ok: true, ...result, ranAt: new Date().toISOString() });
  });
}

export async function GET(request: NextRequest) {
  return POST(request);
}
