import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  duplicates?: unknown;

  constructor(status: number, message: string, options?: { code?: string; details?: unknown; duplicates?: unknown }) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = options?.code;
    this.details = options?.details;
    this.duplicates = options?.duplicates;
  }
}

export function badRequest(message: string, details?: unknown): ApiError {
  return new ApiError(400, message, { code: "BAD_REQUEST", details });
}

export function unauthorized(message = "Your session has expired. Please sign in again."): ApiError {
  return new ApiError(401, message, { code: "UNAUTHENTICATED" });
}

export function forbidden(message = "You do not have access to this resource."): ApiError {
  return new ApiError(403, message, { code: "FORBIDDEN" });
}

export function notFound(message = "Not found."): ApiError {
  return new ApiError(404, message, { code: "NOT_FOUND" });
}

export function conflict(message: string, options?: { code?: string; details?: unknown; duplicates?: unknown }): ApiError {
  return new ApiError(409, message, { code: options?.code ?? "CONFLICT", details: options?.details, duplicates: options?.duplicates });
}

export function unprocessable(message: string, details?: unknown): ApiError {
  return new ApiError(422, message, { code: "UNPROCESSABLE", details });
}

export function zodMessage(error: ZodError): string {
  const first = error.issues[0];
  if (!first) return "Some fields are invalid.";
  const path = first.path.join(".");
  return path ? `${path}: ${first.message}` : first.message;
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { error: error.message, code: error.code, details: error.details, duplicates: error.duplicates },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json({ error: zodMessage(error), code: "VALIDATION_ERROR", details: error.issues }, { status: 400 });
  }
  if (error instanceof SyntaxError) {
    return NextResponse.json({ error: "The request body could not be read.", code: "BAD_JSON" }, { status: 400 });
  }
  console.error("[karo] Unhandled API error:", error);
  return NextResponse.json(
    { error: "Something went wrong on our side. Your data was not changed. Please try again.", code: "INTERNAL" },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

export function json<T>(data: T, init?: { status?: number; headers?: Record<string, string> }): NextResponse {
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) },
  });
}
