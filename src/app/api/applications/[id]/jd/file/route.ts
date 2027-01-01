import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readFormData } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { saveJdFileRecord } from "@/lib/services/jd";
import { deleteStoredFiles, extractDocumentText, getExtension, saveBuffer, uploadRequestLimit, validateUpload } from "@/lib/storage";
import { badRequest } from "@/lib/errors";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const form = await readFormData(request, uploadRequestLimit("jd"));
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("Choose a job description file to upload.");
    const buffer = Buffer.from(await file.arrayBuffer());
    const checked = validateUpload(file.name, file.type, buffer.length, buffer, "jd");
    const storageKey = saveBuffer(buffer, checked.ext);
    try {
      let text: string | null = null;
      let textError: string | null = null;
      try {
        text = await extractDocumentText(buffer, getExtension(checked.fileName));
        if (!text || text.trim().length < 20) {
          text = null;
          textError = "No readable text could be extracted from this file. You can paste the JD text instead.";
        }
      } catch {
        textError = "Text extraction failed for this file. You can paste the JD text instead.";
      }
      const jd = saveJdFileRecord(user.id, id, {
        fileName: checked.fileName,
        mimeType: checked.mimeType,
        size: buffer.length,
        storageKey,
        text,
        textError,
      });
      return json({ jd }, { status: 201 });
    } catch (error) {
      deleteStoredFiles([storageKey]);
      throw error;
    }
  });
}
