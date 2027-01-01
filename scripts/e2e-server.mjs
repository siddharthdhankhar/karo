/**
 * Starts the production build on port 3100 with a throwaway database and upload
 * directory, so end-to-end runs never touch the developer's real workspace.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const port = process.env.KARO_E2E_PORT || "3100";
const dataDir = path.join(root, "data");
for (const name of ["e2e.db", "e2e.db-wal", "e2e.db-shm", "e2e.db-journal"]) {
  fs.rmSync(path.join(dataDir, name), { force: true });
}
fs.rmSync(path.join(dataDir, "e2e-uploads"), { recursive: true, force: true });

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "start", "-p", port, "-H", "127.0.0.1"], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "production",
    KARO_APP_URL: `http://127.0.0.1:${port}`,
    KARO_DB_PATH: path.join(dataDir, "e2e.db"),
    KARO_UPLOAD_DIR: path.join(dataDir, "e2e-uploads"),
    KARO_COOKIE_SECURE: "false",
    KARO_ENABLE_DEMO: "true",
    KARO_SHOW_RESET_LINK: "true",
    KARO_ENABLE_SCHEDULER: "false",
  },
});

const stop = () => {
  if (!child.killed) child.kill();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
child.on("exit", (code) => process.exit(code ?? 0));
