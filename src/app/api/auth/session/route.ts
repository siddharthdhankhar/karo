import { handle, json } from "@/lib/api";
import { getCurrentUser } from "@/lib/session";

export async function GET() {
  return handle(async () => {
    const user = await getCurrentUser();
    return json({ user, authenticated: Boolean(user) });
  });
}
