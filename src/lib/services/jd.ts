import type { DB } from "../db";
import { getDb } from "../db";
import { ApiError, conflict, notFound, unprocessable } from "../errors";
import { logActivity, newId, nowIso, parseJson, rebuildApplicationFts, requireActiveApplication, touchApplication, type AppRow } from "../core";
import { deleteStoredFiles } from "../storage";
import { normalizeHttpUrl } from "../url";
import { extractJd, JdExtractionError, sanitizeSummary } from "../jd-extractor";
import { assertEditable } from "./events";
import { addRound } from "./events";
import type { JdMeta, JdSummary } from "../types";

interface JdRow {
  id: string;
  application_id: string;
  user_id: string;
  source_type: "text" | "file" | "url";
  original_url: string | null;
  original_text: string | null;
  original_file_name: string | null;
  document_id: string | null;
  summary_json: string | null;
  extraction_status: "none" | "succeeded" | "failed";
  extraction_engine: "ai" | "local" | null;
  extraction_error: string | null;
  extracted_at: string | null;
  summary_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

export function emptyJdMeta(): JdMeta {
  return {
    exists: false,
    sourceType: null,
    originalUrl: null,
    originalFileName: null,
    documentId: null,
    hasOriginalText: false,
    originalTextLength: 0,
    extractionStatus: "none",
    extractionEngine: null,
    extractionError: null,
    extractedAt: null,
    summaryUpdatedAt: null,
    summary: null,
    createdAt: null,
    updatedAt: null,
  };
}

function mapJdMeta(row: JdRow | undefined): JdMeta {
  if (!row) return emptyJdMeta();
  return {
    exists: true,
    sourceType: row.source_type,
    originalUrl: row.original_url,
    originalFileName: row.original_file_name,
    documentId: row.document_id,
    hasOriginalText: Boolean(row.original_text && row.original_text.trim()),
    originalTextLength: row.original_text?.length ?? 0,
    extractionStatus: row.extraction_status,
    extractionEngine: row.extraction_engine,
    extractionError: row.extraction_error,
    extractedAt: row.extracted_at,
    summaryUpdatedAt: row.summary_updated_at,
    summary: parseJson<JdSummary | null>(row.summary_json, null),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getJdRow(db: DB, userId: string, applicationId: string): JdRow | undefined {
  return db.prepare("SELECT * FROM job_descriptions WHERE application_id = ? AND user_id = ?").get(applicationId, userId) as JdRow | undefined;
}

export function getJdMeta(db: DB, userId: string, applicationId: string): JdMeta {
  return mapJdMeta(getJdRow(db, userId, applicationId));
}

export function getJdFull(db: DB, userId: string, applicationId: string): JdMeta & { originalText: string | null } {
  const app = requireActiveApplication(db, userId, applicationId);
  const row = getJdRow(db, userId, app.id);
  return { ...mapJdMeta(row), originalText: row?.original_text ?? null };
}

function cleanupOldJdDocument(db: DB, old: JdRow | undefined) {
  if (!old?.document_id) return;
  const doc = db.prepare("SELECT id, storage_key FROM documents WHERE id = ? AND user_id = ?").get(old.document_id, old.user_id) as
    | { id: string; storage_key: string }
    | undefined;
  if (!doc) return;
  db.prepare("DELETE FROM documents WHERE id = ?").run(doc.id);
  try {
    deleteStoredFiles([doc.storage_key]);
  } catch {
    // A dangling stored file is harmless; DB integrity is preserved.
  }
}

function upsertJdBase(
  db: DB,
  app: AppRow,
  values: {
    sourceType: "text" | "file" | "url";
    originalUrl: string | null;
    originalText: string | null;
    originalFileName: string | null;
    documentId: string | null;
    extractionStatus: "none" | "failed";
    extractionError: string | null;
    at: string;
  },
  old: JdRow | undefined,
) {
  if (old) {
    db.prepare(
      `UPDATE job_descriptions SET source_type = ?, original_url = ?, original_text = ?, original_file_name = ?, document_id = ?,
       summary_json = NULL, extraction_status = ?, extraction_engine = NULL, extraction_error = ?, extracted_at = NULL, summary_updated_at = NULL, updated_at = ?
       WHERE id = ?`,
    ).run(
      values.sourceType,
      values.originalUrl,
      values.originalText,
      values.originalFileName,
      values.documentId,
      values.extractionStatus,
      values.extractionError,
      values.at,
      old.id,
    );
  } else {
    db.prepare(
      `INSERT INTO job_descriptions
       (id, application_id, user_id, source_type, original_url, original_text, original_file_name, document_id, summary_json, extraction_status, extraction_engine, extraction_error, extracted_at, summary_updated_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, NULL, NULL, ?, ?)`,
    ).run(
      newId(),
      app.id,
      app.user_id,
      values.sourceType,
      values.originalUrl,
      values.originalText,
      values.originalFileName,
      values.documentId,
      values.extractionStatus,
      values.extractionError,
      values.at,
      values.at,
    );
  }
}

export function saveJdText(userId: string, applicationId: string, rawText: string, now: Date = new Date(), db: DB = getDb()): JdMeta {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  const text = rawText.replace(/\r\n/g, "\n").trim();
  if (!text) throw unprocessable("Paste the job description text first.");
  if (text.length > 500_000) throw unprocessable("That job description is too long (500,000 characters max). The original text wasn't changed.");
  const at = now.toISOString();
  const old = getJdRow(db, userId, app.id);
  db.transaction(() => {
    upsertJdBase(
      db,
      app,
      { sourceType: "text", originalUrl: null, originalText: text, originalFileName: null, documentId: null, extractionStatus: "none", extractionError: null, at },
      old,
    );
    cleanupOldJdDocument(db, old);
    const clearedUrl = old?.source_type === "url" && app.job_description_url === old.original_url ? null : app.job_description_url;
    db.prepare("UPDATE applications SET job_description_url = ? WHERE id = ?").run(clearedUrl, app.id);
    logActivity(db, {
      userId,
      applicationId: app.id,
      type: "jd_updated",
      message: "Job description text updated",
      createdAt: at,
      coalesceWithinMs: 2 * 60_000,
    });
    touchApplication(db, app.id, at);
    rebuildApplicationFts(db, app.id);
  })();
  return getJdMeta(db, userId, app.id);
}

export function saveJdUrl(userId: string, applicationId: string, rawUrl: string, now: Date = new Date(), db: DB = getDb()): JdMeta {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  let url: string | null;
  try {
    url = normalizeHttpUrl(rawUrl);
  } catch (error) {
    throw unprocessable(error instanceof Error ? error.message : "Enter a valid JD URL.");
  }
  if (!url) throw unprocessable("Enter the job description URL.");
  const at = now.toISOString();
  const old = getJdRow(db, userId, app.id);
  db.transaction(() => {
    upsertJdBase(
      db,
      app,
      {
        sourceType: "url",
        originalUrl: url,
        originalText: null,
        originalFileName: null,
        documentId: null,
        extractionStatus: "none",
        extractionError: null,
        at,
      },
      old,
    );
    cleanupOldJdDocument(db, old);
    db.prepare("UPDATE applications SET job_description_url = ? WHERE id = ?").run(url, app.id);
    logActivity(db, {
      userId,
      applicationId: app.id,
      type: "jd_updated",
      message: "Job description link saved (URL only — KARO never scrapes job pages)",
      createdAt: at,
      coalesceWithinMs: 2 * 60_000,
    });
    touchApplication(db, app.id, at);
    rebuildApplicationFts(db, app.id);
  })();
  return getJdMeta(db, userId, app.id);
}

export interface JdFileRecord {
  fileName: string;
  mimeType: string;
  size: number;
  storageKey: string;
  text: string | null;
  textError: string | null;
}

export function saveJdFileRecord(userId: string, applicationId: string, record: JdFileRecord, now: Date = new Date(), db: DB = getDb()): JdMeta {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  const at = now.toISOString();
  const old = getJdRow(db, userId, app.id);
  const text = (record.text ?? "").trim();
  const extractionError = record.textError || (!text ? "No readable text was found in this document. The original file is preserved, but extraction can't run yet." : null);
  db.transaction(() => {
    const docId = newId();
    db.prepare(
      `INSERT INTO documents (id, user_id, application_id, category, name, file_name, mime_type, size, storage_key, created_at)
       VALUES (?, ?, ?, 'JD', 'Job Description', ?, ?, ?, ?, ?)`,
    ).run(docId, userId, app.id, record.fileName, record.mimeType, record.size, record.storageKey, at);
    upsertJdBase(
      db,
      app,
      {
        sourceType: "file",
        originalUrl: null,
        originalText: text || null,
        originalFileName: record.fileName,
        documentId: docId,
        extractionStatus: extractionError ? "failed" : "none",
        extractionError,
        at,
      },
      old,
    );
    cleanupOldJdDocument(db, old);
    logActivity(db, {
      userId,
      applicationId: app.id,
      type: "jd_updated",
      message: `Job description document uploaded: ${record.fileName}`,
      createdAt: at,
      coalesceWithinMs: 2 * 60_000,
    });
    touchApplication(db, app.id, at);
    rebuildApplicationFts(db, app.id);
  })();
  return getJdMeta(db, userId, app.id);
}

export function deleteJd(userId: string, applicationId: string, now: Date = new Date(), db: DB = getDb()) {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  const old = getJdRow(db, userId, app.id);
  if (!old) throw notFound("No job description is saved for this application.");
  const at = now.toISOString();
  db.transaction(() => {
    db.prepare("DELETE FROM job_descriptions WHERE id = ?").run(old.id);
    cleanupOldJdDocument(db, old);
    if (app.job_description_url && app.job_description_url === old.original_url) {
      db.prepare("UPDATE applications SET job_description_url = NULL WHERE id = ?").run(app.id);
    }
    logActivity(db, { userId, applicationId: app.id, type: "jd_removed", message: "Job description removed", createdAt: at });
    touchApplication(db, app.id, at);
    rebuildApplicationFts(db, app.id);
  })();
}

export interface ExtractionDraftResult {
  draft: JdSummary;
  engine: "ai" | "local";
  notice: string;
  preservedOriginal: boolean;
}

export async function extractJdForApplication(userId: string, applicationId: string, db: DB = getDb()): Promise<ExtractionDraftResult> {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  const row = getJdRow(db, userId, app.id);
  const fail = (message: string): never => {
    const at = nowIso();
    if (row) {
      db.prepare("UPDATE job_descriptions SET extraction_status = 'failed', extraction_error = ?, updated_at = ? WHERE id = ?").run(message, at, row.id);
    }
    throw new ApiError(422, `${message} The original job description is preserved.`, { code: "EXTRACTION_FAILED" });
  };
  if (!row) throw unprocessable("Add a job description before running extraction.");
  if (row.source_type === "url" || !row.original_text || row.original_text.trim().length < 40) {
    return fail(
      row.source_type === "url"
        ? "KARO stores JD URLs only and never scrapes job pages, so there is no text to extract. Paste the JD text or upload the document to run extraction."
        : "There isn't enough job-description text to extract from.",
    );
  }
  try {
    const result = await extractJd({ originalText: row.original_text!, companyName: app.company_name, role: app.role });
    db.prepare("UPDATE job_descriptions SET extraction_error = NULL, updated_at = ? WHERE id = ?").run(nowIso(), row.id);
    return { draft: result.summary, engine: result.engine, notice: result.notice, preservedOriginal: true };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const message =
      error instanceof JdExtractionError
        ? error.message
        : "Extraction couldn't be completed. The original job description is preserved; you can review it or edit the summary manually.";
    return fail(message);
  }
}

export interface SaveSummaryInput {
  summary: unknown;
  selectedRounds?: Array<{ name: string; type: string; customType?: string | null; notes?: string | null }>;
  applyFields?: { location?: string | null; salary?: string | null; workMode?: string | null };
}

export function saveJdSummary(userId: string, applicationId: string, input: SaveSummaryInput, now: Date = new Date(), db: DB = getDb()): JdMeta {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  const row = getJdRow(db, userId, app.id);
  if (!row) throw unprocessable("Add a job description before saving a summary.");
  const raw = (input.summary ?? {}) as Record<string, unknown>;
  const requestedEngine = raw.engine === "local" ? "local" : "ai";
  const summary = sanitizeSummary(raw, requestedEngine);
  const at = now.toISOString();
  const previousExtractedAt = row.extracted_at;

  db.transaction(() => {
    db.prepare(
      `UPDATE job_descriptions SET summary_json = ?, extraction_status = 'succeeded', extraction_engine = ?, extraction_error = NULL,
       extracted_at = COALESCE(extracted_at, ?), summary_updated_at = ?, updated_at = ? WHERE id = ?`,
    ).run(JSON.stringify(summary), summary.engine, previousExtractedAt ?? at, at, at, row.id);

    if (input.applyFields) {
      const location = typeof input.applyFields.location === "string" ? input.applyFields.location.trim().slice(0, 200) : "";
      const salary = typeof input.applyFields.salary === "string" ? input.applyFields.salary.trim().slice(0, 200) : "";
      const workMode = ["On-site", "Hybrid", "Remote"].includes(String(input.applyFields.workMode)) ? String(input.applyFields.workMode) : "";
      const sets: string[] = [];
      const vals: unknown[] = [];
      if (location) {
        sets.push("location = ?");
        vals.push(location);
      }
      if (salary) {
        sets.push("salary = ?");
        vals.push(salary);
      }
      if (workMode) {
        sets.push("work_mode = ?");
        vals.push(workMode);
      }
      if (sets.length) {
        db.prepare(`UPDATE applications SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).run(...vals, at, app.id);
        logActivity(db, {
          userId,
          applicationId: app.id,
          type: "details_updated",
          message: "Application details updated from JD summary",
          createdAt: at,
          coalesceWithinMs: 2 * 60_000,
        });
      }
    }

    if (Array.isArray(input.selectedRounds)) {
      for (const r of input.selectedRounds) {
        addRound(userId, app.id, { name: r.name, type: r.type, customType: r.customType ?? null, notes: r.notes ?? null }, now, db);
      }
    }

    logActivity(db, {
      userId,
      applicationId: app.id,
      type: "jd_summary_saved",
      message: "JD summary reviewed and saved",
      createdAt: at,
      coalesceWithinMs: 2 * 60_000,
    });
    touchApplication(db, app.id, at);
    rebuildApplicationFts(db, app.id);
  })();
  return getJdMeta(db, userId, app.id);
}

export function saveJdSummaryWithEngine(summary: JdSummary, input: SaveSummaryInput): SaveSummaryInput {
  return { ...input, summary: { ...(input.summary as object), engine: summary.engine } };
}
