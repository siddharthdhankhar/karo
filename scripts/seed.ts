/**
 * Seeds the demo account and a realistic workspace.
 * Safe to re-run: the demo workspace is only seeded when the account has no applications.
 */
import { ensureDemoUser, DEMO_EMAIL, DEMO_PASSWORD } from "../src/lib/demo";
import { getDb } from "../src/lib/db";

const db = getDb();
const user = ensureDemoUser(db);
const count = db.prepare("SELECT COUNT(*) AS c FROM applications WHERE user_id = ?").get(user.id) as { c: number };
console.log(`KARO demo workspace ready: ${user.email} / ${DEMO_PASSWORD} (${count.c} applications)`);
console.log(`Database: ${process.env.KARO_DB_PATH ?? "./data/karo.db"}`);
