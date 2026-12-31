/**
 * Start the Next.js server only after Postgres is migrated and verified.
 * Render start command: npm run start
 */

import { spawn } from "child_process";
import { ensureDatabaseReady } from "../src/lib/dbBoot";

async function main() {
  await ensureDatabaseReady();
  const child = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["next", "start", ...process.argv.slice(2)],
    { stdio: "inherit", env: process.env }
  );
  const shutdown = (signal: NodeJS.Signals) => {
    if (!child.killed) child.kill(signal);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  child.on("exit", (code, signal) => {
    if (signal) process.exit(1);
    process.exit(code ?? 1);
  });
}

main().catch((error) => {
  console.error("[boot] database startup failed", error);
  process.exit(1);
});
