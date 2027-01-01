import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { DB } from "../db";
import { getDb } from "../db";
import { conflict, notFound, unauthorized, unprocessable } from "../errors";
import { ensureNotificationPreferences, newId, nowIso, randomToken, toBool } from "../core";
import { isValidTimezone } from "../time";
import type { User } from "../types";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SESSION_DAYS = 30;

interface UserRow {
  id: string;
  email: string;
  password_hash: string | null;
  google_id: string | null;
  name: string;
  avatar_url: string | null;
  onboarded: number;
  timezone: string;
  focus: string;
  follow_up_days: number;
  created_at: string;
  updated_at: string;
}

export function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatar_url,
    onboarded: toBool(row.onboarded),
    timezone: row.timezone,
    focus: row.focus,
    followUpDays: row.follow_up_days,
    hasPassword: Boolean(row.password_hash),
    createdAt: row.created_at,
  };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], "hex");
  const expected = Buffer.from(parts[5], "hex");
  try {
    const actual = scryptSync(password, salt, expected.length, { N: n, r, p, maxmem: 64 * 1024 * 1024 });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function getUserRowByEmail(db: DB, email: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE").get(normalizeEmail(email)) as UserRow | undefined;
}

export function getUserById(userId: string, db: DB = getDb()): User | null {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as UserRow | undefined;
  return row ? mapUser(row) : null;
}

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
  timezone?: string;
}

export function registerUser(input: RegisterInput, db: DB = getDb()): User {
  const email = normalizeEmail(input.email);
  const name = input.name.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw unprocessable("Enter a valid email address.");
  if (name.length < 1 || name.length > 80) throw unprocessable("Enter your name (up to 80 characters).");
  if (input.password.length < 8) throw unprocessable("Password must be at least 8 characters.");
  if (input.password.length > 128) throw unprocessable("Password is too long.");
  if (getUserRowByEmail(db, email)) {
    throw conflict("An account with this email already exists. Try signing in instead.", { code: "EMAIL_IN_USE" });
  }
  const id = newId();
  const at = nowIso();
  const tz = input.timezone && isValidTimezone(input.timezone) ? input.timezone : "UTC";
  db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, email, password_hash, name, onboarded, timezone, focus, follow_up_days, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, 'Both', 10, ?, ?)`,
    ).run(id, email, hashPassword(input.password), name, tz, at, at);
    ensureNotificationPreferences(db, id, at);
  })();
  return getUserById(id, db)!;
}

export function authenticateWithPassword(email: string, password: string, db: DB = getDb()): User | null {
  const row = getUserRowByEmail(db, email);
  if (!row) {
    // Keep timing roughly comparable for unknown emails.
    verifyPassword(password, `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${"00".repeat(16)}$${"00".repeat(64)}`);
    return null;
  }
  if (!verifyPassword(password, row.password_hash)) return null;
  return mapUser(row);
}

export interface CreatedSession {
  token: string;
  expiresAt: string;
  user: User;
}

export function createSession(userId: string, db: DB = getDb()): CreatedSession {
  const token = randomToken(32);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  db.prepare("INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)").run(
    newId(),
    userId,
    hashToken(token),
    expires.toISOString(),
    now.toISOString(),
  );
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as UserRow | undefined;
  if (!row) throw notFound("User not found.");
  return { token, expiresAt: expires.toISOString(), user: mapUser(row) };
}

export function getUserBySessionToken(token: string | undefined | null, db: DB = getDb()): User | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, u.*
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(hashToken(token)) as (UserRow & { session_id: string; expires_at: string }) | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(row.session_id);
    return null;
  }
  return mapUser(row);
}

export function destroySession(token: string | undefined | null, db: DB = getDb()) {
  if (!token) return;
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

export function destroyAllSessions(userId: string, db: DB = getDb()) {
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}

export function findOrCreateGoogleUser(
  profile: { googleId: string; email: string; name: string; avatarUrl: string | null },
  db: DB = getDb(),
): { user: User; created: boolean } {
  const email = normalizeEmail(profile.email);
  if (!profile.googleId || !email) throw unprocessable("Google did not return a verified email address.");
  const byGoogle = db.prepare("SELECT * FROM users WHERE google_id = ?").get(profile.googleId) as UserRow | undefined;
  if (byGoogle) {
    db.prepare("UPDATE users SET avatar_url = COALESCE(?, avatar_url), updated_at = ? WHERE id = ?").run(
      profile.avatarUrl,
      nowIso(),
      byGoogle.id,
    );
    return { user: getUserById(byGoogle.id, db)!, created: false };
  }
  const byEmail = getUserRowByEmail(db, email);
  if (byEmail) {
    db.prepare("UPDATE users SET google_id = ?, avatar_url = COALESCE(?, avatar_url), updated_at = ? WHERE id = ?").run(
      profile.googleId,
      profile.avatarUrl,
      nowIso(),
      byEmail.id,
    );
    return { user: getUserById(byEmail.id, db)!, created: false };
  }
  const id = newId();
  const at = nowIso();
  const name = profile.name.trim().slice(0, 80) || email.split("@")[0];
  db.transaction(() => {
    db.prepare(
      `INSERT INTO users (id, email, google_id, name, avatar_url, onboarded, timezone, focus, follow_up_days, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 'UTC', 'Both', 10, ?, ?)`,
    ).run(id, email, profile.googleId, name, profile.avatarUrl, at, at);
    ensureNotificationPreferences(db, id, at);
  })();
  return { user: getUserById(id, db)!, created: true };
}

export function createPasswordReset(email: string, db: DB = getDb()): { token: string; user: User; expiresAt: string } | null {
  const row = getUserRowByEmail(db, email);
  if (!row) return null;
  const token = randomToken(32);
  const now = new Date();
  const expires = new Date(now.getTime() + 60 * 60 * 1000);
  db.transaction(() => {
    db.prepare("UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL").run(now.toISOString(), row.id);
    db.prepare(
      "INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
    ).run(newId(), row.id, hashToken(token), expires.toISOString(), now.toISOString());
  })();
  return { token, user: mapUser(row), expiresAt: expires.toISOString() };
}

export function validateResetToken(token: string, db: DB = getDb()): { valid: boolean; email?: string } {
  const row = db
    .prepare(
      `SELECT p.expires_at, p.used_at, u.email FROM password_reset_tokens p JOIN users u ON u.id = p.user_id
       WHERE p.token_hash = ?`,
    )
    .get(hashToken(token)) as { expires_at: string; used_at: string | null; email: string } | undefined;
  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) return { valid: false };
  return { valid: true, email: row.email };
}

export function resetPasswordWithToken(token: string, newPassword: string, db: DB = getDb()): User {
  if (newPassword.length < 8) throw unprocessable("Password must be at least 8 characters.");
  if (newPassword.length > 128) throw unprocessable("Password is too long.");
  const row = db
    .prepare(
      `SELECT p.id, p.user_id, p.expires_at, p.used_at, u.* FROM password_reset_tokens p JOIN users u ON u.id = p.user_id
       WHERE p.token_hash = ?`,
    )
    .get(hashToken(token)) as (UserRow & { user_id: string; expires_at: string; used_at: string | null; id: string }) | undefined;
  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    throw unprocessable("This reset link is invalid or has expired. Request a new one.");
  }
  const at = nowIso();
  db.transaction(() => {
    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(hashPassword(newPassword), at, row.user_id);
    db.prepare("UPDATE password_reset_tokens SET used_at = ? WHERE id = ?").run(at, row.id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(row.user_id);
  })();
  return getUserById(row.user_id, db)!;
}

export interface ProfilePatch {
  name?: string;
  timezone?: string;
  focus?: string;
  followUpDays?: number;
  onboarded?: boolean;
}

export function updateProfile(userId: string, patch: ProfilePatch, db: DB = getDb()): User {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as UserRow | undefined;
  if (!row) throw notFound("User not found.");
  const sets: string[] = [];
  const values: unknown[] = [];
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (name.length < 1 || name.length > 80) throw unprocessable("Name must be between 1 and 80 characters.");
    sets.push("name = ?");
    values.push(name);
  }
  if (patch.timezone !== undefined) {
    if (!isValidTimezone(patch.timezone)) throw unprocessable("Choose a valid timezone.");
    sets.push("timezone = ?");
    values.push(patch.timezone);
  }
  if (patch.focus !== undefined) {
    if (!["Internship", "Placement / Full-time", "Both"].includes(patch.focus)) throw unprocessable("Choose a valid focus.");
    sets.push("focus = ?");
    values.push(patch.focus);
  }
  if (patch.followUpDays !== undefined) {
    if (!Number.isInteger(patch.followUpDays) || patch.followUpDays < 1 || patch.followUpDays > 60) {
      throw unprocessable("Follow-up window must be between 1 and 60 days.");
    }
    sets.push("follow_up_days = ?");
    values.push(patch.followUpDays);
  }
  if (patch.onboarded !== undefined) {
    sets.push("onboarded = ?");
    values.push(patch.onboarded ? 1 : 0);
  }
  if (sets.length) {
    sets.push("updated_at = ?");
    values.push(nowIso(), userId);
    db.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).run(...values);
  }
  return getUserById(userId, db)!;
}

/**
 * Changes (or sets) the account password and revokes every other session, so a stolen or forgotten
 * session on another device stops working. The caller's own session is kept when its token is given.
 */
export function changePassword(
  userId: string,
  currentPassword: string | null,
  newPassword: string,
  db: DB = getDb(),
  keepSessionToken?: string | null,
): void {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as UserRow | undefined;
  if (!row) throw notFound("User not found.");
  if (newPassword.length < 8) throw unprocessable("New password must be at least 8 characters.");
  if (newPassword.length > 128) throw unprocessable("Password is too long.");
  if (row.password_hash) {
    if (!currentPassword || !verifyPassword(currentPassword, row.password_hash)) {
      throw unprocessable("Your current password is incorrect.");
    }
  }
  const at = nowIso();
  db.transaction(() => {
    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(hashPassword(newPassword), at, userId);
    if (keepSessionToken) {
      db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").run(userId, hashToken(keepSessionToken));
    } else {
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
    }
  })();
}

export function requireUserExists(userId: string, db: DB = getDb()): User {
  const user = getUserById(userId, db);
  if (!user) throw unauthorized();
  return user;
}
