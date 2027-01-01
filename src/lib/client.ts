import type { DuplicateMatch } from "./types";

export class ApiClientError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  duplicates?: DuplicateMatch[];

  constructor(message: string, status: number, extra?: { code?: string; details?: unknown; duplicates?: DuplicateMatch[] }) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = extra?.code;
    this.details = extra?.details;
    this.duplicates = extra?.duplicates;
  }
}

type Options = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
};

/** Thin fetch wrapper for KARO's JSON API. Throws ApiClientError with the server's message. */
export async function api<T>(url: string, options: Options = {}): Promise<T> {
  const init: RequestInit = {
    method: options.method ?? (options.body !== undefined || options.formData ? "POST" : "GET"),
    credentials: "same-origin",
    headers: { Accept: "application/json" },
    signal: options.signal,
  };
  if (options.formData) {
    init.body = options.formData;
  } else if (options.body !== undefined) {
    init.headers = { ...init.headers, "Content-Type": "application/json" };
    init.body = JSON.stringify(options.body);
  }
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiClientError("KARO couldn't reach the server. Check your connection and try again.", 0);
  }
  const contentType = response.headers.get("content-type") ?? "";
  const data = contentType.includes("application/json") ? await response.json().catch(() => null) : null;
  if (!response.ok) {
    const message =
      (data && typeof data.error === "string" && data.error) || `The request failed (${response.status}). Please try again.`;
    throw new ApiClientError(message, response.status, {
      code: data?.code,
      details: data?.details,
      duplicates: data?.duplicates,
    });
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Please try again.";
}
