import type { NextRequest } from "next/server";
import { handle, guardOrigin, json } from "@/lib/api";
import { requireApiUser } from "@/lib/session";
import { deleteAppDocument, getDocumentOwned } from "@/lib/services/documents";
import { contentDisposition, deleteStoredFiles, readStoredFile } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Ctx) {
  return handle(async () => {
    const user = await requireApiUser();
    const { id } = await context.params;
    const doc = getDocumentOwned(user.id, id);
    const buffer = readStoredFile(doc.storage_key);
    const download = request.nextUrl.searchParams.get("download") === "1";
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": doc.mime_type || "application/octet-stream",
        "Content-Disposition": contentDisposition(doc.file_name, !download),
        "Content-Length": String(buffer.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}

export async function DELETE(request: NextRequest, context: Ctx) {
  return handle(async () => {
    guardOrigin(request);
    const user = await requireApiUser();
    const { id } = await context.params;
    const result = deleteAppDocument(user.id, id);
    try {
      deleteStoredFiles([result.storageKey]);
    } catch {
      // The database row is gone; a dangling private file is harmless.
    }
    return json({ ok: true, message: "Document removed." });
  });
}
