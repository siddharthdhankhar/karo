import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readFormData, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { createResume, deleteResume, listResumes, updateResume } from "@/lib/services/documents";
import { deleteStoredFiles, saveBuffer, uploadRequestLimit, validateUpload } from "@/lib/storage";
import { badRequest } from "@/lib/errors";

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    return json({ resumes: listResumes(user.id) });
  });
}

export async function POST(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const form = await readFormData(request, uploadRequestLimit("resume"));
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("Choose a resume file to upload.");
    const name = String(form.get("name") ?? "").trim();
    const version = String(form.get("version") ?? "").trim() || null;
    const isMaster = form.get("isMaster") === "true";
    if (!name) throw badRequest("Give this resume a name, like “Master” or “Backend”.");
    const buffer = Buffer.from(await file.arrayBuffer());
    const checked = validateUpload(file.name, file.type, buffer.length, buffer, "resume");
    const storageKey = saveBuffer(buffer, checked.ext);
    let resume;
    try {
      resume = createResume(user.id, {
        name,
        version,
        isMaster,
        fileName: checked.fileName,
        mimeType: checked.mimeType,
        size: buffer.length,
        storageKey,
      });
    } catch (error) {
      // Never leave an uploaded file on disk when its database record was rejected.
      deleteStoredFiles([storageKey]);
      throw error;
    }
    return json({ resume }, { status: 201 });
  });
}

export async function PATCH(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    if (typeof body.id !== "string") throw badRequest("Resume id is required.");
    const resume = updateResume(user.id, body.id, {
      name: body.name as string | undefined,
      version: body.version as string | null | undefined,
      isMaster: body.isMaster as boolean | undefined,
    });
    return json({ resume });
  });
}

export async function DELETE(request: NextRequest) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const id = request.nextUrl.searchParams.get("id");
    if (!id) throw badRequest("Resume id is required.");
    deleteResume(user.id, id);
    return json({ ok: true, message: "Resume removed from your library. Applications that used it keep their original snapshot." });
  });
}
