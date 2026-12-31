/**
 * Manual disk → Postgres import. Safe to re-run.
 * Usage: DATABASE_URL=... npx tsx scripts/migrate.ts
 */

import { closePool } from "../src/lib/db";
import { ensureDatabaseReady } from "../src/lib/dbBoot";

async function main() {
  const { report } = await ensureDatabaseReady();
  console.log(JSON.stringify(report, null, 2));
  await closePool();
}

main().catch(async (error) => {
  console.error("[migrate] failed", error);
  try {
    await closePool();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
