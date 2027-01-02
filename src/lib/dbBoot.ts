/**
 * Boot-time database readiness: schema, disk import, verification.
 * Must finish before the app serves requests.
 */

import { databaseUrlLooksPooled, requireDatabaseUrl } from "./db";
import { ensureSchema, readDocUnsafe, writeDocUnsafe } from "./appStore";
import { migrateDiskToPostgres, type MigrationReport } from "./diskMigration";

export interface DatabaseReadyState {
  report: MigrationReport;
}

let readyPromise: Promise<DatabaseReadyState> | null = null;
let ready = false;

export function isDatabaseReady(): boolean {
  return ready;
}

async function initializeMissingStores(): Promise<void> {
  const { seedPingsIfEmpty, cleanupDemoLivePings } = await import("./store");
  const { seedHistoryIfEmpty } = await import("./pingHistory");
  const { emptyGrowthFile } = await import("./growth");
  const { emptyPresenceFile } = await import("./presence");
  const { emptyTrustFile } = await import("./trustStore");
  const { emptySubscribersFile } = await import("./subscribers");
  const { emptyMapboxUsage } = await import("./mapboxQuota");
  const { emptyTrialFile } = await import("./trialStore");
  const { emptyPhoneFile } = await import("./phoneStore");

  await seedPingsIfEmpty();
  await cleanupDemoLivePings();
  await seedHistoryIfEmpty();
  if ((await readDocUnsafe("trust")) == null) {
    await writeDocUnsafe("trust", emptyTrustFile());
  }
  if ((await readDocUnsafe("subscribers")) == null) {
    await writeDocUnsafe("subscribers", emptySubscribersFile());
  }
  if ((await readDocUnsafe("growth")) == null) {
    await writeDocUnsafe("growth", emptyGrowthFile());
  }
  if ((await readDocUnsafe("presence")) == null) {
    await writeDocUnsafe("presence", emptyPresenceFile());
  }
  if ((await readDocUnsafe("mapbox-usage")) == null) {
    await writeDocUnsafe("mapbox-usage", emptyMapboxUsage());
  }
  if ((await readDocUnsafe("trials")) == null) {
    await writeDocUnsafe("trials", emptyTrialFile());
  }
  if ((await readDocUnsafe("phones")) == null) {
    await writeDocUnsafe("phones", emptyPhoneFile());
  }
}

async function boot(): Promise<DatabaseReadyState> {
  requireDatabaseUrl();
  if (
    process.env.DATABASE_URL &&
    process.env.DATABASE_URL.includes("neon.tech") &&
    !databaseUrlLooksPooled()
  ) {
    console.warn(
      "[db] DATABASE_URL does not look like a Neon pooled (-pooler) connection string"
    );
  }

  await ensureSchema();
  const report = await migrateDiskToPostgres();
  await initializeMissingStores();

  console.info("[db] ready", {
    dataDir: report.dataDir,
    imported: report.imported,
    catchUp: report.catchUp,
    alreadyApplied: report.alreadyApplied,
    stores: report.stores,
  });

  ready = true;
  return { report };
}

export async function ensureDatabaseReady(): Promise<DatabaseReadyState> {
  if (ready && readyPromise) return readyPromise;
  if (!readyPromise) {
    readyPromise = boot().catch((error) => {
      ready = false;
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}
