import type { DB } from "../db";
import { getDb } from "../db";
import { conflict, notFound, unprocessable } from "../errors";
import { logActivity, newId, nowIso, rebuildApplicationFts, requireActiveApplication, touchApplication } from "../core";
import { DOCUMENT_CATEGORIES, LINK_CATEGORIES, OFFER_STATUSES, UPLOAD_DOCUMENT_CATEGORIES, WORK_MODES, type OfferStatus } from "../constants";
import { cancelOfferReminders, syncOfferDeadlineReminders } from "../reminders";
import { normalizeHttpUrl } from "../url";
import { assertEditable } from "./events";
import type { DocumentItem, ExternalLinkItem, OfferItem, ResumeItem } from "../types";

export interface OfferRow {
  id: string;
  application_id: string;
  user_id: string;
  offer_date: string | null;
  position: string | null;
  compensation: string | null;
  joining_date: string | null;
  acceptance_deadline: string | null;
  offer_status: OfferStatus;
  notes: string;
  created_at: string;
  updated_at: string;
}

export function effectiveOfferStatus(row: Pick<OfferRow, "offer_status" | "acceptance_deadline">, now: Date | string = new Date()): { status: OfferStatus; expired: boolean } {
  const nowMs = typeof now === "string" ? new Date(now).getTime() : now.getTime();
  const expired = row.offer_status === "Pending" && Boolean(row.acceptance_deadline) && new Date(row.acceptance_deadline!).getTime() < nowMs;
  return { status: expired ? "Expired" : row.offer_status, expired };
}

export function mapOffer(row: OfferRow | undefined, now: Date | string = new Date()): OfferItem | null {
  if (!row) return null;
  const effective = effectiveOfferStatus(row, now);
  return {
    id: row.id,
    offerDate: row.offer_date,
    position: row.position,
    compensation: row.compensation,
    joiningDate: row.joining_date,
    acceptanceDeadline: row.acceptance_deadline,
    offerStatus: row.offer_status,
    effectiveStatus: effective.status,
    expired: effective.expired,
    notes: row.notes,
    updatedAt: row.updated_at,
  };
}

export function getOfferRow(db: DB, applicationId: string): OfferRow | undefined {
  return db.prepare("SELECT * FROM offers WHERE application_id = ?").get(applicationId) as OfferRow | undefined;
}

function textOrNull(value: string | null | undefined, max: number, label: string): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) throw unprocessable(`${label} must be ${max} characters or fewer.`);
  return trimmed;
}

function dateOnly(value: string | null | undefined, label: string): string | null {
  const v = textOrNull(value, 20, label);
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw unprocessable(`${label} must be a valid date.`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw unprocessable(`${label} must be a valid date.`);
  return v;
}

function isoOrNull(value: string | null | undefined, label: string): string | null {
  const v = textOrNull(value, 60, label);
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw unprocessable(`${label} is not a valid date and time.`);
  return d.toISOString();
}

export interface OfferInput {
  offerDate?: string | null;
  position?: string | null;
  compensation?: string | null;
  joiningDate?: string | null;
  acceptanceDeadline?: string | null;
  offerStatus?: string;
  notes?: string | null;
}

export function upsertOffer(userId: string, applicationId: string, input: OfferInput, now: Date = new Date(), db: DB = getDb()): OfferItem {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  const old = getOfferRow(db, app.id);
  const at = now.toISOString();
  const offerDate = input.offerDate !== undefined ? dateOnly(input.offerDate, "Offer date") : old?.offer_date ?? null;
  const position = input.position !== undefined ? textOrNull(input.position, 140, "Position") : old?.position ?? null;
  const compensation = input.compensation !== undefined ? textOrNull(input.compensation, 120, "CTC / stipend") : old?.compensation ?? null;
  const joiningDate = input.joiningDate !== undefined ? dateOnly(input.joiningDate, "Joining date") : old?.joining_date ?? null;
  const acceptanceDeadline =
    input.acceptanceDeadline !== undefined ? isoOrNull(input.acceptanceDeadline, "Acceptance deadline") : old?.acceptance_deadline ?? null;
  const offerStatus = (input.offerStatus !== undefined ? input.offerStatus : old?.offer_status ?? "Pending") as OfferStatus;
  if (!OFFER_STATUSES.includes(offerStatus)) throw unprocessable("Choose a valid offer status.");
  const notes = input.notes !== undefined ? textOrNull(input.notes, 5000, "Offer notes") ?? "" : old?.notes ?? "";
  const id = old?.id ?? newId();

  db.transaction(() => {
    if (old) {
      db.prepare(
        `UPDATE offers SET offer_date = ?, position = ?, compensation = ?, joining_date = ?, acceptance_deadline = ?, offer_status = ?, notes = ?, updated_at = ? WHERE id = ?`,
      ).run(offerDate, position, compensation, joiningDate, acceptanceDeadline, offerStatus, notes, at, id);
    } else {
      db.prepare(
        `INSERT INTO offers (id, application_id, user_id, offer_date, position, compensation, joining_date, acceptance_deadline, offer_status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, app.id, userId, offerDate, position, compensation, joiningDate, acceptanceDeadline, offerStatus, notes, at, at);
    }
    const current = { id, user_id: userId, application_id: app.id, acceptance_deadline: acceptanceDeadline, offer_status: offerStatus };
    syncOfferDeadlineReminders(db, current, app, now);
    touchApplication(db, app.id, at);
    let message = old ? "Offer details updated" : "Offer recorded";
    if (old && old.offer_status !== offerStatus) message = `Offer marked ${offerStatus}`;
    else if (!old && offerStatus !== "Pending") message = `Offer recorded as ${offerStatus}`;
    logActivity(db, {
      userId,
      applicationId: app.id,
      type: old && old.offer_status !== offerStatus ? "offer_status_changed" : old ? "offer_updated" : "offer_added",
      message,
      metadata: { offerStatus },
      createdAt: at,
      coalesceWithinMs: old && old.offer_status === offerStatus ? 60_000 : undefined,
    });
  })();
  return mapOffer(getOfferRow(db, app.id), now)!;
}

export function deleteOffer(userId: string, applicationId: string, now: Date = new Date(), db: DB = getDb()) {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  const old = getOfferRow(db, app.id);
  if (!old) throw notFound("No offer is recorded for this application.");
  const at = now.toISOString();
  db.transaction(() => {
    cancelOfferReminders(db, app.id, at);
    db.prepare("DELETE FROM offers WHERE id = ?").run(old.id);
    touchApplication(db, app.id, at);
    logActivity(db, { userId, applicationId: app.id, type: "offer_removed", message: "Offer details removed", createdAt: at });
  })();
}

/* ------------------------------- External links ------------------------------- */

interface LinkRow {
  id: string;
  application_id: string;
  user_id: string;
  label: string;
  url: string;
  category: string;
  created_at: string;
}

function mapLink(row: LinkRow): ExternalLinkItem {
  return { id: row.id, label: row.label, url: row.url, category: row.category, createdAt: row.created_at };
}

export function getLinks(db: DB, applicationId: string): ExternalLinkItem[] {
  return (db.prepare("SELECT * FROM application_links WHERE application_id = ? ORDER BY created_at ASC").all(applicationId) as LinkRow[]).map(mapLink);
}

export interface LinkInput {
  label?: string | null;
  url: string;
  category?: string;
}

export function addLink(userId: string, applicationId: string, input: LinkInput, now: Date = new Date(), db: DB = getDb()): ExternalLinkItem {
  const app = requireActiveApplication(db, userId, applicationId);
  assertEditable(app);
  const category = input.category && LINK_CATEGORIES.includes(input.category as (typeof LINK_CATEGORIES)[number]) ? input.category : "Other";
  let url: string | null;
  try {
    url = normalizeHttpUrl(input.url);
  } catch (error) {
    throw unprocessable(error instanceof Error ? error.message : "Enter a valid URL.");
  }
  if (!url) throw unprocessable("Enter a link URL.");
  const label = textOrNull(input.label, 100, "Link label") ?? category;
  const id = newId();
  const at = now.toISOString();
  db.transaction(() => {
    db.prepare("INSERT INTO application_links (id, application_id, user_id, label, url, category, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      id,
      app.id,
      userId,
      label,
      url,
      category,
      at,
    );
    touchApplication(db, app.id, at);
    logActivity(db, { userId, applicationId: app.id, type: "link_added", message: `Link added: ${label}`, createdAt: at, coalesceWithinMs: 30_000 });
  })();
  return mapLink(db.prepare("SELECT * FROM application_links WHERE id = ?").get(id) as LinkRow);
}

export function deleteLink(userId: string, linkId: string, now: Date = new Date(), db: DB = getDb()): void {
  const row = db.prepare("SELECT * FROM application_links WHERE id = ? AND user_id = ?").get(linkId, userId) as LinkRow | undefined;
  if (!row) throw notFound("Link not found.");
  const app = requireActiveApplication(db, userId, row.application_id);
  assertEditable(app);
  const at = now.toISOString();
  db.transaction(() => {
    db.prepare("DELETE FROM application_links WHERE id = ?").run(linkId);
    touchApplication(db, app.id, at);
    logActivity(db, { userId, applicationId: app.id, type: "link_removed", message: `Link removed: ${row.label}`, createdAt: at });
  })();
}

/* ---------------------------------- Resumes ---------------------------------- */

interface ResumeRow {
  id: string;
  user_id: string;
  name: string;
  version: string | null;
  is_master: number;
  document_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface ResumeJoinedRow extends ResumeRow {
  file_name: string | null;
  mime_type: string | null;
  size: number | null;
  usage_count?: number;
}

const RESUME_SELECT = `
  SELECT r.*, d.file_name, d.mime_type, d.size,
    (SELECT COUNT(*) FROM applications a WHERE a.resume_id = r.id AND a.deleted_at IS NULL) AS usage_count
  FROM resumes r LEFT JOIN documents d ON d.id = r.document_id
`;

function mapResume(row: ResumeJoinedRow): ResumeItem {
  return {
    id: row.id,
    name: row.name,
    version: row.version,
    isMaster: Boolean(row.is_master),
    documentId: row.document_id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    size: row.size,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    usageCount: Number(row.usage_count ?? 0),
  };
}

export function listResumes(userId: string, db: DB = getDb()): ResumeItem[] {
  const rows = db
    .prepare(`${RESUME_SELECT} WHERE r.user_id = ? AND r.deleted_at IS NULL ORDER BY r.is_master DESC, r.updated_at DESC`)
    .all(userId) as ResumeJoinedRow[];
  return rows.map(mapResume);
}

export function getResumeOwned(userId: string, resumeId: string, db: DB = getDb()): ResumeItem {
  const row = db.prepare(`${RESUME_SELECT} WHERE r.id = ? AND r.user_id = ? AND r.deleted_at IS NULL`).get(resumeId, userId) as ResumeJoinedRow | undefined;
  if (!row) throw notFound("Resume not found.");
  return mapResume(row);
}

export interface ResumeCreateInput {
  name: string;
  version?: string | null;
  isMaster?: boolean;
  fileName: string;
  mimeType: string;
  size: number;
  storageKey: string;
}

export function createResume(userId: string, input: ResumeCreateInput, now: Date = new Date(), db: DB = getDb()): ResumeItem {
  const name = textOrNull(input.name, 80, "Resume name");
  if (!name) throw unprocessable("Give this resume version a name (for example, Backend).");
  const version = textOrNull(input.version, 30, "Version label");
  const at = now.toISOString();
  const id = newId();
  const docId = newId();
  const hasExisting = (db.prepare("SELECT COUNT(*) AS c FROM resumes WHERE user_id = ? AND deleted_at IS NULL").get(userId) as { c: number }).c > 0;
  const makeMaster = input.isMaster === true || !hasExisting;
  db.transaction(() => {
    db.prepare(
      `INSERT INTO documents (id, user_id, application_id, category, name, file_name, mime_type, size, storage_key, created_at)
       VALUES (?, ?, NULL, 'Resume', ?, ?, ?, ?, ?, ?)`,
    ).run(docId, userId, name, input.fileName, input.mimeType, input.size, input.storageKey, at);
    if (makeMaster) db.prepare("UPDATE resumes SET is_master = 0 WHERE user_id = ?").run(userId);
    db.prepare(
      "INSERT INTO resumes (id, user_id, name, version, is_master, document_id, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)",
    ).run(id, userId, name, version, makeMaster ? 1 : 0, docId, at, at);
    logActivity(db, { userId, type: "resume_added", message: `Resume added to library: ${name}${version ? ` ${version}` : ""}`, createdAt: at });
  })();
  return getResumeOwned(userId, id, db);
}

export interface ResumePatch {
  name?: string;
  version?: string | null;
  isMaster?: boolean;
}

export function updateResume(userId: string, resumeId: string, patch: ResumePatch, now: Date = new Date(), db: DB = getDb()): ResumeItem {
  const current = getResumeOwned(userId, resumeId, db);
  const name = patch.name !== undefined ? textOrNull(patch.name, 80, "Resume name") : current.name;
  if (!name) throw unprocessable("Resume name cannot be empty.");
  const version = patch.version !== undefined ? textOrNull(patch.version, 30, "Version label") : current.version;
  const isMaster = patch.isMaster !== undefined ? patch.isMaster : current.isMaster;
  const at = now.toISOString();
  db.transaction(() => {
    if (isMaster) db.prepare("UPDATE resumes SET is_master = 0 WHERE user_id = ? AND id != ?").run(userId, resumeId);
    db.prepare("UPDATE resumes SET name = ?, version = ?, is_master = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(
      name,
      version,
      isMaster ? 1 : 0,
      at,
      resumeId,
      userId,
    );
    db.prepare("UPDATE documents SET name = ? WHERE id = ? AND user_id = ?").run(name, current.documentId, userId);
  })();
  // Existing application snapshots intentionally keep the exact name/version that was used when applying.
  return getResumeOwned(userId, resumeId, db);
}

export function deleteResume(userId: string, resumeId: string, now: Date = new Date(), db: DB = getDb()): void {
  const resume = getResumeOwned(userId, resumeId, db);
  const at = now.toISOString();
  db.transaction(() => {
    // Soft delete: applications keep resume_id + resume_snapshot so the exact resume used stays recorded.
    db.prepare("UPDATE resumes SET deleted_at = ?, is_master = 0, updated_at = ? WHERE id = ? AND user_id = ?").run(at, at, resumeId, userId);
    logActivity(db, { userId, type: "resume_removed", message: `Resume removed from library: ${resume.name}${resume.version ? ` ${resume.version}` : ""}`, createdAt: at });
  })();
}

/* ------------------------------ Application documents ------------------------------ */

interface DocumentRow {
  id: string;
  user_id: string;
  application_id: string | null;
  category: string;
  name: string;
  file_name: string;
  mime_type: string;
  size: number;
  storage_key: string;
  created_at: string;
}

export function mapDocument(row: DocumentRow): DocumentItem {
  return {
    id: row.id,
    applicationId: row.application_id,
    category: row.category,
    name: row.name,
    fileName: row.file_name,
    mimeType: row.mime_type,
    size: row.size,
    createdAt: row.created_at,
  };
}

export function listApplicationDocuments(db: DB, applicationId: string): DocumentItem[] {
  const rows = db.prepare("SELECT * FROM documents WHERE application_id = ? ORDER BY created_at DESC").all(applicationId) as DocumentRow[];
  return rows.map(mapDocument);
}

export interface AppDocumentInput {
  applicationId: string;
  category: string;
  name?: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  storageKey: string;
}

export function createAppDocument(userId: string, input: AppDocumentInput, now: Date = new Date(), db: DB = getDb()): DocumentItem {
  const app = requireActiveApplication(db, userId, input.applicationId);
  assertEditable(app);
  if (!UPLOAD_DOCUMENT_CATEGORIES.includes(input.category as (typeof UPLOAD_DOCUMENT_CATEGORIES)[number])) {
    throw unprocessable("Choose a valid document category. Resumes are linked from the library and JDs are added in the JD section.");
  }
  const name = textOrNull(input.name, 120, "Document name") ?? input.fileName.slice(0, 120);
  const at = now.toISOString();
  const id = newId();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO documents (id, user_id, application_id, category, name, file_name, mime_type, size, storage_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, app.id, input.category, name, input.fileName, input.mimeType, input.size, input.storageKey, at);
    touchApplication(db, app.id, at);
    logActivity(db, { userId, applicationId: app.id, type: "document_added", message: `${input.category} added: ${input.fileName}`, createdAt: at });
  })();
  return mapDocument(db.prepare("SELECT * FROM documents WHERE id = ?").get(id) as DocumentRow);
}

export function getDocumentOwned(userId: string, documentId: string, db: DB = getDb()): DocumentRow {
  const row = db.prepare("SELECT * FROM documents WHERE id = ? AND user_id = ?").get(documentId, userId) as DocumentRow | undefined;
  if (!row) throw notFound("Document not found.");
  return row;
}

export function deleteAppDocument(userId: string, documentId: string, now: Date = new Date(), db: DB = getDb()): { storageKey: string } {
  const doc = getDocumentOwned(userId, documentId, db);
  if (doc.category === "Resume") throw conflict("Resumes are managed from the Resumes library.", { code: "RESUME_DOCUMENT" });
  if (!doc.application_id) throw notFound("Document not found.");
  const app = requireActiveApplication(db, userId, doc.application_id);
  assertEditable(app);
  const jdRef = db.prepare("SELECT id FROM job_descriptions WHERE document_id = ?").get(doc.id) as { id: string } | undefined;
  if (jdRef) throw conflict("This file is the original job description. Replace or remove it from the JD section instead.", { code: "JD_DOCUMENT" });
  const resumeRef = db.prepare("SELECT id FROM resumes WHERE document_id = ?").get(doc.id) as { id: string } | undefined;
  if (resumeRef) throw conflict("This file belongs to a resume version and can't be deleted here.", { code: "RESUME_DOCUMENT" });
  const at = now.toISOString();
  db.transaction(() => {
    db.prepare("DELETE FROM documents WHERE id = ?").run(doc.id);
    touchApplication(db, app.id, at);
    logActivity(db, { userId, applicationId: app.id, type: "document_removed", message: `Document removed: ${doc.file_name}`, createdAt: at });
  })();
  return { storageKey: doc.storage_key };
}

export function validDocumentCategory(category: string): boolean {
  return (DOCUMENT_CATEGORIES as readonly string[]).includes(category) && !["Resume", "JD"].includes(category);
}

export function isWorkMode(value: string): boolean {
  return (WORK_MODES as readonly string[]).includes(value);
}
