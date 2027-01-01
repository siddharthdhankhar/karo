import type { NextRequest } from "next/server";
import { handle, guardOrigin, json, readFormData } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { createAppDocument, validDocumentCategory } from "@/lib/services/documents";
import { deleteStoredFiles, saveBuffer, uploadRequestLimit, validateUpload } from "@/lib/storage";
import { badRequest, unprocessable } from "@/lib/errors";
import { UPLOAD_DOCUMENT_CATEGORIES } from "@/lib/constants";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const form = await readFormData(request, uploadRequestLimit("document"));
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("Choose a file to upload.");
    const category = String(form.get("category") ?? "");
    if (!validDocumentCategory(category)) {
      throw unprocessable(`Choose a category: ${UPLOAD_DOCUMENT_CATEGORIES.join(", ")}.`);
    }
    const name = String(form.get("name") ?? "").trim() || null;
    const buffer = Buffer.from(await file.arrayBuffer());
    const checked = validateUpload(file.name, file.type, buffer.length, buffer, "document");
    const storageKey = saveBuffer(buffer, checked.ext);
    let document;
    try {
      document = createAppDocument(user.id, {
        applicationId: id,
        category,
        name,
        fileName: checked.fileName,
        mimeType: checked.mimeType,
        size: buffer.length,
        storageKey,
      });
    } catch (error) {
      // Ownership, archive-state or validation failures must not leave an orphaned file behind.
      deleteStoredFiles([storageKey]);
      throw error;
    }
    return json({ document }, { status: 201 });
  });
}
