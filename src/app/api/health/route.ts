import { getDb } from "@/lib/db";
import { handle, json } from "@/lib/api";

export async function GET() {
  return handle(() => {
    const db = getDb();
    const row = db.prepare("SELECT 1 AS ok").get() as { ok: number };
    return json({ ok: row.ok === 1, service: "karo", time: new Date().toISOString() });
  });
}
