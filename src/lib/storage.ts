import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { extractText as unpdfExtractText } from "unpdf";
import mammoth from "mammoth";
import { ApiError, unprocessable } from "./errors";

export type UploadKind = "resume" | "jd" | "document";

const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".rtf": "application/rtf",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".zip": "application/zip",
};

const POLICIES: Record<UploadKind, { extensions: string[]; maxBytes: number; label: string }> = {
  resume: {
    extensions: [".pdf", ".doc", ".docx", ".txt", ".md", ".rtf"],
    maxBytes: 10 * 1024 * 1024,
    label: "PDF, DOC, DOCX, TXT, MD or RTF up to 10 MB",
  },
  jd: {
    extensions: [".pdf", ".docx", ".txt", ".md"],
    maxBytes: 10 * 1024 * 1024,
    label: "PDF, DOCX, TXT or MD up to 10 MB",
  },
  document: {
    extensions: [".pdf", ".doc", ".docx", ".txt", ".md", ".rtf", ".ppt", ".pptx", ".xlsx", ".csv", ".png", ".jpg", ".jpeg", ".webp", ".zip"],
    maxBytes: 15 * 1024 * 1024,
    label: "PDF, Office documents, TXT, MD, CSV, images or ZIP up to 15 MB",
  },
};

/** Room for multipart boundaries and small text fields on top of the file's own limit. */
const MULTIPART_OVERHEAD_BYTES = 256 * 1024;

/** Hard cap for the whole request body of an upload of the given kind. */
export function uploadRequestLimit(kind: UploadKind): number {
  return POLICIES[kind].maxBytes + MULTIPART_OVERHEAD_BYTES;
}

export function uploadRoot(): string {
  return path.resolve(process.env.KARO_UPLOAD_DIR || path.join(process.cwd(), "data", "uploads"));
}

export function sanitizeFileName(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "file";
  const clean = base.replace(/[\u0000-\u001f\u007f"]/g, "").trim();
  return (clean || "file").slice(0, 180);
}

export function getExtension(fileName: string): string {
  return path.extname(sanitizeFileName(fileName)).toLowerCase();
}

export function validateUpload(fileName: string, mimeType: string, size: number, buffer: Buffer, kind: UploadKind): { ext: string; mimeType: string; fileName: string } {
  const safeName = sanitizeFileName(fileName);
  const ext = getExtension(safeName);
  const policy = POLICIES[kind];
  if (!ext) throw new ApiError(415, `Unsupported file type. Upload ${policy.label}.`, { code: "UNSUPPORTED_FILE" });
  if (!policy.extensions.includes(ext)) {
    throw new ApiError(415, `${ext} files aren't supported here. Upload ${policy.label}.`, { code: "UNSUPPORTED_FILE" });
  }
  if (!size || size <= 0) throw unprocessable("That file is empty.");
  if (buffer.length > policy.maxBytes || size > policy.maxBytes) {
    throw new ApiError(413, `That file is too large. Upload ${policy.label}.`, { code: "FILE_TOO_LARGE" });
  }
  if (!magicMatches(buffer, ext)) {
    throw new ApiError(415, `This file doesn't look like a valid ${ext.slice(1).toUpperCase()} file. It may be corrupted or renamed.`, { code: "INVALID_FILE" });
  }
  return { ext, mimeType: MIME_BY_EXT[ext] ?? "application/octet-stream", fileName: safeName };
}

function magicMatches(buffer: Buffer, ext: string): boolean {
  const ascii = (start: number, end: number) => buffer.subarray(start, end).toString("latin1");
  switch (ext) {
    case ".pdf":
      return ascii(0, 5) === "%PDF-";
    case ".docx":
    case ".pptx":
    case ".xlsx":
    case ".zip":
      return buffer.length > 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    case ".doc":
    case ".ppt":
      return buffer.length > 8 && buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
    case ".png":
      return buffer.length > 8 && buffer[0] === 0x89 && ascii(1, 4) === "PNG";
    case ".jpg":
    case ".jpeg":
      return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case ".webp":
      return buffer.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
    case ".txt":
    case ".md":
    case ".rtf":
    case ".csv":
      return !buffer.subarray(0, Math.min(buffer.length, 4096)).includes(0);
    default:
      return false;
  }
}

export function saveBuffer(buffer: Buffer, ext: string): string {
  const now = new Date();
  const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}${ext}`;
  const target = path.join(uploadRoot(), key);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer, { mode: 0o600 });
  return key;
}

function resolveKey(storageKey: string): string {
  const root = uploadRoot();
  const target = path.resolve(root, storageKey);
  if (!target.startsWith(root + path.sep)) throw new Error("Invalid storage key.");
  return target;
}

export function readStoredFile(storageKey: string): Buffer {
  const target = resolveKey(storageKey);
  if (!fs.existsSync(target)) throw new ApiError(404, "The stored file could not be found.", { code: "FILE_MISSING" });
  return fs.readFileSync(target);
}

export function deleteStoredFiles(keys: string[]) {
  for (const key of keys) {
    try {
      fs.unlinkSync(resolveKey(key));
    } catch {
      // Missing files are already effectively deleted; cleanup continues.
    }
  }
}

/** Extracts readable text from formats KARO can parse. Returns null for non-text formats. */
export async function extractDocumentText(buffer: Buffer, ext: string): Promise<string | null> {
  try {
    if (ext === ".txt" || ext === ".md" || ext === ".csv") {
      return buffer.toString("utf8").replace(/\r\n/g, "\n").trim();
    }
    if (ext === ".rtf") {
      return buffer.toString("utf8").replace(/\\[a-z]+-?\d* ?/gi, " ").replace(/[{}]/g, " ").replace(/\s+/g, " ").trim();
    }
    if (ext === ".pdf") {
      const result = await unpdfExtractText(new Uint8Array(buffer), { mergePages: true });
      return String(result.text ?? "").replace(/\r\n/g, "\n").trim();
    }
    if (ext === ".docx") {
      const result = await mammoth.extractRawText({ buffer });
      return (result.value ?? "").replace(/\r\n/g, "\n").trim();
    }
    return null;
  } catch (error) {
    console.error("[karo] Text extraction failed:", error);
    throw new Error("Could not read text from this document.");
  }
}

export function contentDisposition(fileName: string, inline: boolean): string {
  const safe = sanitizeFileName(fileName);
  const ascii = safe.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

export const UPLOAD_HINTS = {
  resume: POLICIES.resume.label,
  jd: POLICIES.jd.label,
  document: POLICIES.document.label,
};
