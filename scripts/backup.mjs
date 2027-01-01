/**
 * Consistent online backup of KARO's SQLite database and private uploads.
 *
 * Plain Node ESM (no TypeScript, no devDependencies) so the same script runs from a checkout and
 * inside the pruned production image:
 *
 *   npm run backup                 -> data/backups/karo-backup-<timestamp>/
 *   npm run backup -- <directory>  -> <directory>/
 *
 * Safe to run while the app is serving: SQLite's backup API copies a consistent snapshot
 * (including pages still in the WAL) to a standalone karo.db, then the snapshot is checked
 * with PRAGMA integrity_check before the uploads directory is copied next to it.
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

/** Plain `node`/`tsx` scripts don't get Next.js's automatic .env loading, so read .env.local / .env here. */
function loadLocalEnv() {
  for (const file of [".env.local", ".env"]) {
    const full = path.join(process.cwd(), file);
    if (!fs.existsSync(full)) continue;
    for (const raw of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq < 1) continue;
      const key = line.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;
      let value = line.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      process.env[key] = value;
    }
  }
}
loadLocalEnv();

const dbPath = path.resolve(process.env.KARO_DB_PATH || path.join(process.cwd(), "data", "karo.db"));
const uploadDir = path.resolve(process.env.KARO_UPLOAD_DIR || path.join(process.cwd(), "data", "uploads"));
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = path.resolve(process.argv[2] ?? path.join(process.cwd(), "data", "backups", `karo-backup-${stamp}`));

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}. Set KARO_DB_PATH if it lives elsewhere.`);
  process.exit(1);
}

const databaseTarget = path.join(outDir, "karo.db");
const uploadsTarget = path.join(outDir, "uploads");

fs.mkdirSync(outDir, { recursive: true });
if (fs.existsSync(databaseTarget) || fs.existsSync(uploadsTarget)) {
  console.error(`Refusing to overwrite an existing backup in ${outDir}. Choose an empty output directory.`);
  process.exit(1);
}

const source = new Database(dbPath, { fileMustExist: true });
try {
  await source.backup(databaseTarget);
} finally {
  source.close();
}

const snapshot = new Database(databaseTarget, { fileMustExist: true });
try {
  const integrity = snapshot.pragma("integrity_check", { simple: true });
  if (integrity !== "ok") throw new Error(`Backup failed SQLite integrity_check: ${String(integrity)}`);
  const tables = snapshot.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table'").get();
  if (tables.c < 1) throw new Error("Backup database has no tables.");
  // The source runs in WAL mode, which the copy inherits. Switch the copy to a rollback journal so
  // the backup is one self-contained karo.db with no -wal/-shm sidecar files to keep together.
  snapshot.pragma("journal_mode = DELETE");
} finally {
  snapshot.close();
}
for (const suffix of ["-wal", "-shm"]) fs.rmSync(`${databaseTarget}${suffix}`, { force: true });

const hasUploads = fs.existsSync(uploadDir);
if (hasUploads) fs.cpSync(uploadDir, uploadsTarget, { recursive: true });

fs.writeFileSync(
  path.join(outDir, "manifest.json"),
  JSON.stringify(
    {
      product: "KARO",
      createdAt: new Date().toISOString(),
      database: path.basename(databaseTarget),
      uploadsIncluded: hasUploads,
      sourceDatabase: dbPath,
      note: "Restore while the app is stopped: copy karo.db to KARO_DB_PATH (delete karo.db-wal and karo.db-shm first) and uploads/ to KARO_UPLOAD_DIR.",
    },
    null,
    2,
  ),
);

console.log(`Backup written to ${outDir}`);
console.log(`  database: ${databaseTarget} (integrity_check ok)`);
console.log(`  uploads:  ${hasUploads ? uploadsTarget : "none found, skipped"}`);
