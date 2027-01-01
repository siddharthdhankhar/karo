import type { NextRequest } from "next/server";
import { ApiError, badRequest, errorResponse, forbidden } from "./errors";
import { assertSameOrigin } from "./session";
export { json } from "./errors";

const MAX_JSON_BYTES = 2_000_000;

/** Runs a route handler and converts thrown errors into consistent API responses. */
export async function handle(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Reads a request body while enforcing a hard byte limit. A Content-Length header is only a
 * hint (it can be absent on chunked uploads or wrong), so the stream itself is counted.
 */
async function readBodyLimited(request: Request, maxBytes: number, message: string): Promise<Buffer> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new ApiError(413, message, { code: "PAYLOAD_TOO_LARGE" });
  }
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let exceeded = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        exceeded = true;
        break;
      }
      chunks.push(value);
    }
  } finally {
    // Stop reading; the remainder of an oversized body is never buffered, and the connection is
    // closed or drained by the server once the 413 response is sent.
    reader.releaseLock();
  }
  if (exceeded) throw new ApiError(413, message, { code: "PAYLOAD_TOO_LARGE" });
  return Buffer.concat(chunks, total);
}

/** Reads and parses a JSON request body with a size guard. */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const raw = await readBodyLimited(request, MAX_JSON_BYTES, "Request body is too large.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    throw badRequest("Request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw badRequest("Request body must be a JSON object.");
  return parsed as Record<string, unknown>;
}

/**
 * Reads a multipart upload with a hard total-size limit (file + form fields) before the body is
 * buffered, so an oversized or chunked upload cannot exhaust memory before validateUpload runs.
 */
export async function readFormData(request: Request, maxBytes: number): Promise<FormData> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw badRequest("Uploads must be sent as multipart form data.");
  }
  const raw = await readBodyLimited(request, maxBytes, "That file is too large.");
  try {
    return await new Response(new Uint8Array(raw), { headers: { "content-type": contentType } }).formData();
  } catch {
    throw badRequest("The upload could not be read. Check the file and try again.");
  }
}

/** Same-origin guard for cookie-authenticated mutations. */
export function guardOrigin(request: NextRequest) {
  assertSameOrigin(request);
}

export function assertEnabled(condition: boolean, message = "This feature is not enabled on this server.") {
  if (!condition) throw forbidden(message);
}
