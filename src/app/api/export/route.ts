import type { NextRequest } from "next/server";
import { handle } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { exportApplicationsCsv, exportUserData } from "@/lib/services/applications";
import { badRequest } from "@/lib/errors";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const user = await requireApiUser();
    const format = request.nextUrl.searchParams.get("format") ?? "json";
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === "csv") {
      const csv = "\uFEFF" + exportApplicationsCsv(user.id);
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="karo-applications-${stamp}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }
    if (format === "json") {
      const data = exportUserData(user.id);
      return new Response(JSON.stringify(data, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="karo-export-${stamp}.json"`,
          "Cache-Control": "no-store",
        },
      });
    }
    throw badRequest("Choose JSON or CSV export.");
  });
}
