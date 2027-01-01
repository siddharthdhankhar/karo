import { handle, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { getDashboardData } from "@/lib/services/planning";
import { runReminderSweep } from "@/lib/services/notifications";

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    try {
      runReminderSweep(undefined, new Date(), user.id);
    } catch (error) {
      console.error("[karo] Reminder sweep failed:", error);
    }
    return json(getDashboardData(user.id));
  });
}
