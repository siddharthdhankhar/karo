import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { createApplication, listApplications, type ApplicationInput, type ApplicationListParams } from "@/lib/services/applications";
import { purgeExpiredTrash } from "@/lib/services/applications";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const user = await requireApiUser();
    const sp = request.nextUrl.searchParams;
    const params: ApplicationListParams = {};
    for (const key of ["q", "status", "type", "priority", "workMode", "upcoming", "deadline", "company", "role", "location", "sort"] as const) {
      const value = sp.get(key);
      if (value) params[key] = value;
    }
    purgeExpiredTrash(user.id);
    const data = listApplications(user.id, params);
    return json(data);
  });
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const created = createApplication(user.id, body as ApplicationInput);
    return json({ application: created }, { status: 201 });
  });
}
