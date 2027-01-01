import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, setDbForTests, type DB } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { demoEnabled } from "@/lib/demo";
import { appUrl, getClientKey } from "@/lib/session";
import { readFormData, readJson } from "@/lib/api";
import { changePassword, createSession, getUserBySessionToken, registerUser } from "@/lib/services/users";
import { createApplication, permanentlyDeleteApplication, softDeleteApplication } from "@/lib/services/applications";
import { createAppDocument } from "@/lib/services/documents";
import { saveJdFileRecord } from "@/lib/services/jd";
import { deleteStoredFiles, saveBuffer } from "@/lib/storage";
import { GET as cronGet, POST as cronPost } from "@/app/api/cron/reminders/route";
import { POST as demoPost } from "@/app/api/auth/demo/route";

const NOW = new Date("2026-06-10T08:00:00.000Z");
const STRONG_SECRET = "karo-test-cron-secret-0123456789abcdef";

function fakeRequest(headers: Record<string, string>): NextRequest {
  return { headers: new Headers(headers), nextUrl: new URL("http://internal:3000/api/test") } as unknown as NextRequest;
}

function streamedRequest(url: string, body: string, contentType: string): Request {
  const bytes = new TextEncoder().encode(body);
  let offset = 0;
  // Pull-based so cancelling the stream when the limit is hit stops production cleanly.
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + 65_536));
      offset += 65_536;
    },
  });
  // A stream has no Content-Length header, which is exactly how the size guard used to be bypassed.
  return new Request(url, {
    method: "POST",
    body: stream,
    headers: { "content-type": contentType },
    duplex: "half",
  } as unknown as RequestInit);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("demo mode", () => {
  it("is off by default in production and requires an explicit opt-in", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("KARO_ENABLE_DEMO", "");
    expect(demoEnabled()).toBe(false);

    vi.stubEnv("KARO_ENABLE_DEMO", "yes");
    expect(demoEnabled()).toBe(false);

    vi.stubEnv("KARO_ENABLE_DEMO", "true");
    expect(demoEnabled()).toBe(true);
  });

  it("stays available by default in development unless explicitly disabled", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("KARO_ENABLE_DEMO", "");
    expect(demoEnabled()).toBe(true);

    vi.stubEnv("KARO_ENABLE_DEMO", "false");
    expect(demoEnabled()).toBe(false);
  });

  it("refuses to hand out a demo session when disabled in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("KARO_ENABLE_DEMO", "");
    const response = await demoPost(new NextRequest("http://localhost:3000/api/auth/demo", { method: "POST" }));
    expect(response.status).toBe(404);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

describe("rate-limit identity and public URL", () => {
  it("ignores client-supplied forwarding headers unless a trusted proxy is declared", () => {
    vi.stubEnv("KARO_TRUST_PROXY", "");
    expect(getClientKey(fakeRequest({ "x-forwarded-for": "203.0.113.9" }))).toBe("local");
    expect(getClientKey(fakeRequest({ "x-forwarded-for": "203.0.113.9" }))).toBe("local");

    vi.stubEnv("KARO_TRUST_PROXY", "true");
    expect(getClientKey(fakeRequest({ "x-forwarded-for": "203.0.113.9, 10.0.0.2" }))).toBe("203.0.113.9");
    expect(getClientKey(fakeRequest({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
    expect(getClientKey(fakeRequest({}))).toBe("local");
  });

  it("never builds public links from an untrusted Host header in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("KARO_APP_URL", "");
    vi.stubEnv("KARO_TRUST_PROXY", "");
    const spoofed = fakeRequest({ host: "evil.example", "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" });
    expect(() => appUrl(spoofed)).toThrow(ApiError);

    vi.stubEnv("KARO_APP_URL", "https://karo.example.com/");
    expect(appUrl(spoofed)).toBe("https://karo.example.com");

    vi.stubEnv("KARO_APP_URL", "");
    vi.stubEnv("KARO_TRUST_PROXY", "true");
    expect(appUrl(spoofed)).toBe("https://evil.example");
    expect(appUrl(fakeRequest({ host: "karo.example.com", "x-forwarded-proto": "https" }))).toBe("https://karo.example.com");
  });

  it("derives links from the request in non-production when no app URL is configured", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("KARO_APP_URL", "");
    vi.stubEnv("KARO_TRUST_PROXY", "");
    expect(appUrl(fakeRequest({ host: "localhost:3000" }))).toBe("http://localhost:3000");
  });
});

describe("request body limits", () => {
  it("rejects oversized JSON even when no Content-Length header is sent", async () => {
    const body = JSON.stringify({ notes: "x".repeat(2_000_100) });
    await expect(readJson(streamedRequest("http://localhost/api/test", body, "application/json"))).rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  it("still parses normal JSON and rejects malformed or non-object bodies", async () => {
    await expect(readJson(new Request("http://localhost/api/test", { method: "POST", body: JSON.stringify({ a: 1 }) }))).resolves.toEqual({ a: 1 });
    await expect(readJson(new Request("http://localhost/api/test", { method: "POST", body: "[1,2]" }))).rejects.toMatchObject({ status: 400 });
    await expect(readJson(new Request("http://localhost/api/test", { method: "POST", body: "{nope" }))).rejects.toMatchObject({ status: 400 });
  });

  it("caps multipart uploads before parsing and understands valid forms", async () => {
    const form = new FormData();
    form.append("name", "notes");
    form.append("file", new File(["hello"], "notes.txt", { type: "text/plain" }));
    const parsed = await readFormData(new Request("http://localhost/api/upload", { method: "POST", body: form }), 4096);
    const file = parsed.get("file");
    expect(file).toBeInstanceOf(File);
    expect(parsed.get("name")).toBe("notes");

    const bigForm = new FormData();
    bigForm.append("file", new File(["x".repeat(5000)], "big.txt", { type: "text/plain" }));
    await expect(readFormData(new Request("http://localhost/api/upload", { method: "POST", body: bigForm }), 1024)).rejects.toMatchObject({
      status: 413,
    });

    await expect(
      readFormData(new Request("http://localhost/api/upload", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }), 4096),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("cron reminder endpoint", () => {
  let db: DB;

  beforeEach(() => {
    db = createDb(":memory:");
    setDbForTests(db);
  });

  afterEach(() => {
    setDbForTests(null);
    db.close();
  });

  it("is hidden when the secret is missing or too weak to be safe", async () => {
    vi.stubEnv("KARO_CRON_SECRET", "");
    expect((await cronPost(new NextRequest("http://localhost/api/cron/reminders", { method: "POST" }))).status).toBe(404);

    vi.stubEnv("KARO_CRON_SECRET", "short");
    const short = await cronPost(
      new NextRequest("http://localhost/api/cron/reminders", { method: "POST", headers: { authorization: "Bearer short" } }),
    );
    expect(short.status).toBe(404);
  });

  it("rejects missing, wrong and query-string secrets with a strong secret configured", async () => {
    vi.stubEnv("KARO_CRON_SECRET", STRONG_SECRET);

    const missing = await cronPost(new NextRequest("http://localhost/api/cron/reminders", { method: "POST" }));
    expect(missing.status).toBe(401);

    const wrong = await cronPost(
      new NextRequest("http://localhost/api/cron/reminders", { method: "POST", headers: { authorization: `Bearer ${"x".repeat(STRONG_SECRET.length)}` } }),
    );
    expect(wrong.status).toBe(401);

    // The secret is no longer accepted in the URL, where it would leak into logs.
    const viaQuery = await cronGet(new NextRequest(`http://localhost/api/cron/reminders?secret=${STRONG_SECRET}`));
    expect(viaQuery.status).toBe(401);
  });

  it("runs the reminder sweep for a valid bearer secret", async () => {
    vi.stubEnv("KARO_CRON_SECRET", STRONG_SECRET);
    const response = await cronPost(
      new NextRequest("http://localhost/api/cron/reminders", { method: "POST", headers: { authorization: `Bearer ${STRONG_SECRET}` } }),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { ok: boolean; processed: number };
    expect(payload.ok).toBe(true);
    expect(payload.processed).toBe(0);

    const viaGet = await cronGet(
      new NextRequest("http://localhost/api/cron/reminders", { headers: { authorization: `Bearer ${STRONG_SECRET}` } }),
    );
    expect(viaGet.status).toBe(200);
  });
});

describe("session revocation", () => {
  it("changing the password signs out every other session but keeps the caller signed in", () => {
    const db = createDb(":memory:");
    try {
      const user = registerUser({ email: "carol@example.com", password: "Password123!", name: "Carol", timezone: "UTC" }, db);
      const current = createSession(user.id, db);
      const other = createSession(user.id, db);
      const third = createSession(user.id, db);

      changePassword(user.id, "Password123!", "NewPassword456!", db, current.token);

      expect(getUserBySessionToken(current.token, db)?.id).toBe(user.id);
      expect(getUserBySessionToken(other.token, db)).toBeNull();
      expect(getUserBySessionToken(third.token, db)).toBeNull();

      // The new password works and the old one no longer does.
      expect(() => changePassword(user.id, "Password123!", "AnotherPassword789!", db, current.token)).toThrow(ApiError);
    } finally {
      db.close();
    }
  });

  it("revokes every session when no current token is supplied", () => {
    const db = createDb(":memory:");
    try {
      const user = registerUser({ email: "dave@example.com", password: "Password123!", name: "Dave", timezone: "UTC" }, db);
      const session = createSession(user.id, db);
      changePassword(user.id, "Password123!", "NewPassword456!", db);
      expect(getUserBySessionToken(session.token, db)).toBeNull();
    } finally {
      db.close();
    }
  });
});

describe("permanent deletion integrity", () => {
  let db: DB;
  let uploadDir: string;
  let previousUploadDir: string | undefined;

  beforeEach(() => {
    db = createDb(":memory:");
    setDbForTests(db);
    previousUploadDir = process.env.KARO_UPLOAD_DIR;
    uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "karo-uploads-"));
    process.env.KARO_UPLOAD_DIR = uploadDir;
  });

  afterEach(() => {
    if (previousUploadDir === undefined) delete process.env.KARO_UPLOAD_DIR;
    else process.env.KARO_UPLOAD_DIR = previousUploadDir;
    fs.rmSync(uploadDir, { recursive: true, force: true });
    setDbForTests(null);
    db.close();
  });

  it("removes uploaded documents and the original JD file from disk when an application is permanently deleted", () => {
    const alice = registerUser({ email: "alice@example.com", password: "Password123!", name: "Alice", timezone: "UTC" }, db);
    const bob = registerUser({ email: "bob@example.com", password: "Password123!", name: "Bob", timezone: "UTC" }, db);
    const app = createApplication(alice.id, { companyName: "Acme", role: "Intern", applicationType: "Internship" }, NOW, db);

    const docKey = saveBuffer(Buffer.from("cover letter"), ".txt");
    createAppDocument(
      alice.id,
      { applicationId: app.id, category: "Cover Letter", name: "Letter", fileName: "letter.txt", mimeType: "text/plain", size: 12, storageKey: docKey },
      NOW,
      db,
    );
    const jdKey = saveBuffer(Buffer.from("A job description that is long enough to be stored."), ".txt");
    saveJdFileRecord(
      alice.id,
      app.id,
      { fileName: "jd.txt", mimeType: "text/plain", size: 48, storageKey: jdKey, text: "A job description that is long enough to be stored.", textError: null },
      NOW,
      db,
    );
    expect(fs.existsSync(path.join(uploadDir, docKey))).toBe(true);
    expect(fs.existsSync(path.join(uploadDir, jdKey))).toBe(true);

    // Another user cannot trigger any of this.
    expect(() => permanentlyDeleteApplication(bob.id, app.id, db)).toThrow(ApiError);
    softDeleteApplication(alice.id, app.id, NOW, db);
    permanentlyDeleteApplication(alice.id, app.id, db);

    expect(fs.existsSync(path.join(uploadDir, docKey))).toBe(false);
    expect(fs.existsSync(path.join(uploadDir, jdKey))).toBe(false);
    const remaining = db.prepare("SELECT COUNT(*) AS c FROM documents WHERE user_id = ?").get(alice.id) as { c: number };
    expect(remaining.c).toBe(0);
    const jds = db.prepare("SELECT COUNT(*) AS c FROM job_descriptions WHERE user_id = ?").get(alice.id) as { c: number };
    expect(jds.c).toBe(0);
  });

  it("deleteStoredFiles refuses storage keys that escape the upload directory", () => {
    const outside = path.join(os.tmpdir(), `karo-outside-${Date.now()}.txt`);
    fs.writeFileSync(outside, "keep me");
    try {
      // Absolute and relative traversal keys are ignored instead of deleting a file outside the upload root.
      deleteStoredFiles([outside, path.relative(uploadDir, outside)]);
      expect(fs.existsSync(outside)).toBe(true);
    } finally {
      fs.rmSync(outside, { force: true });
    }
  });
});
