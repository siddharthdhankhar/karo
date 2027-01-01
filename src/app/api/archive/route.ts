import { handle, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { getArchivedApplications } from "@/lib/services/applications";

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    return json({ applications: getArchivedApplications(user.id) });
  });
}
