/**
 * One-shot (and catch-up) import of Render disk JSON into Postgres.
 * Idempotent. Uses a transaction-level advisory lock so overlapping
 * new instances do not import at the same time.
 */

import type { PoolClient } from "pg";
import {
  ensureSchema,
  readDocUnsafe,
  readMigration,
  writeDocUnsafe,
  writeMigration,
} from "./appStore";
import { withTransaction } from "./db";
import {
  countRecords,
  DISK_STORE_FILES,
  loadDiskSnapshot,
  type DiskSnapshot,
  type DiskStoreName,
} from "./diskData";

export const DISK_MIGRATION_ID = "disk_json_v1";
const ADVISORY_LOCK_KEY = 872364001;

export interface StoreCountReport {
  store: string;
  disk: number;
  database: number;
  missing: number;
}

export interface MigrationReport {
  dataDir: string | null;
  imported: boolean;
  catchUp: boolean;
  alreadyApplied: boolean;
  stores: StoreCountReport[];
  extras: string[];
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function laterIso(a: unknown, b: unknown): string | undefined {
  const as = typeof a === "string" ? Date.parse(a) : NaN;
  const bs = typeof b === "string" ? Date.parse(b) : NaN;
  if (!Number.isFinite(as) && !Number.isFinite(bs)) {
    return typeof a === "string" ? a : typeof b === "string" ? b : undefined;
  }
  if (!Number.isFinite(as)) return typeof b === "string" ? b : undefined;
  if (!Number.isFinite(bs)) return typeof a === "string" ? a : undefined;
  return bs > as ? (b as string) : (a as string);
}

function pingId(row: unknown): string | null {
  const obj = asObject(row);
  return obj && typeof obj.id === "string" ? obj.id : null;
}

function historyKey(row: unknown): string | null {
  const obj = asObject(row);
  if (!obj) return null;
  if (!Number.isFinite(obj.lat) || !Number.isFinite(obj.lng)) return null;
  const type = typeof obj.type === "string" ? obj.type : "parked";
  const createdAt = typeof obj.createdAt === "string" ? obj.createdAt : "";
  const demo = obj.demo === true ? "1" : "0";
  return `${obj.lat}|${obj.lng}|${type}|${createdAt}|${demo}`;
}

function mergePings(dbValue: unknown, diskValue: unknown, sinceMs: number | null): unknown[] {
  const dbRows = asArray(dbValue);
  const diskRows = asArray(diskValue);
  if (sinceMs == null) return diskRows.length > 0 || dbRows.length === 0 ? diskRows : dbRows;

  const byId = new Map<string, unknown>();
  for (const row of dbRows) {
    const id = pingId(row);
    if (id) byId.set(id, row);
  }
  for (const row of diskRows) {
    const id = pingId(row);
    if (!id || byId.has(id)) continue;
    const obj = asObject(row);
    const created = obj && typeof obj.createdAt === "string" ? Date.parse(obj.createdAt) : NaN;
    const fresh = obj && typeof obj.freshAt === "string" ? Date.parse(obj.freshAt) : NaN;
    const stamp = Math.max(
      Number.isFinite(created) ? created : 0,
      Number.isFinite(fresh) ? fresh : 0
    );
    if (stamp >= sinceMs - 5_000) byId.set(id, row);
  }
  return Array.from(byId.values());
}

function mergeHistory(dbValue: unknown, diskValue: unknown, replace: boolean): unknown[] {
  const diskRows = asArray(diskValue);
  if (replace) return diskRows;
  const seen = new Set<string>();
  const out: unknown[] = [];
  for (const row of [...asArray(dbValue), ...diskRows]) {
    const key = historyKey(row);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

function mergeRecordMap(
  dbValue: unknown,
  diskValue: unknown,
  replace: boolean,
  newer: (dbRow: unknown, diskRow: unknown) => unknown
): Record<string, unknown> {
  const disk = asObject(diskValue) || {};
  if (replace) return { ...disk };
  const db = { ...(asObject(dbValue) || {}) };
  for (const [key, diskRow] of Object.entries(disk)) {
    if (!(key in db)) {
      db[key] = diskRow;
      continue;
    }
    db[key] = newer(db[key], diskRow);
  }
  return db;
}

function newerByUpdatedAt(dbRow: unknown, diskRow: unknown): unknown {
  const db = asObject(dbRow);
  const disk = asObject(diskRow);
  if (!disk) return dbRow;
  if (!db) return diskRow;
  const chosen = laterIso(db.updatedAt, disk.updatedAt);
  return chosen === disk.updatedAt ? diskRow : dbRow;
}

function newerPresence(dbRow: unknown, diskRow: unknown): unknown {
  const db = asObject(dbRow);
  const disk = asObject(diskRow);
  if (!disk) return dbRow;
  if (!db) return diskRow;
  const chosen = laterIso(db.at, disk.at);
  return chosen === disk.at ? diskRow : dbRow;
}

function mergeGrowth(dbValue: unknown, diskValue: unknown, replace: boolean): unknown {
  const disk = asObject(diskValue);
  if (replace) return diskValue ?? emptyGrowth();
  if (!disk) return dbValue ?? emptyGrowth();
  const db = asObject(dbValue) || emptyGrowth();

  const dbUsers = asObject(db.users) || {};
  const diskUsers = asObject(disk.users) || {};
  const users: Record<string, unknown> = { ...dbUsers };

  for (const [deviceId, diskUserRaw] of Object.entries(diskUsers)) {
    const diskUser = asObject(diskUserRaw);
    if (!diskUser) continue;
    const existing = asObject(users[deviceId]);
    if (!existing) {
      users[deviceId] = diskUser;
      continue;
    }
    const grants = mergeGrants(existing.grants, diskUser.grants);
    users[deviceId] = {
      ...diskUser,
      ...existing,
      createdAt: existing.createdAt || diskUser.createdAt,
      firstPingAt: existing.firstPingAt || diskUser.firstPingAt,
      referredBy: existing.referredBy || diskUser.referredBy,
      referredByDeviceId: existing.referredByDeviceId || diskUser.referredByDeviceId,
      customerId: existing.customerId || diskUser.customerId,
      grantExpiresAt: laterIso(existing.grantExpiresAt, diskUser.grantExpiresAt),
      grants,
      earlyReporterGranted:
        existing.earlyReporterGranted === true || diskUser.earlyReporterGranted === true,
      referralRewarded:
        existing.referralRewarded === true || diskUser.referralRewarded === true,
      phoneVerifiedAt: existing.phoneVerifiedAt || diskUser.phoneVerifiedAt,
      phoneHash: existing.phoneHash || diskUser.phoneHash,
      inviteRewardPending:
        existing.inviteRewardPending === true || diskUser.inviteRewardPending === true,
      pendingInviteDays: Math.max(
        Number(existing.pendingInviteDays) || 0,
        Number(diskUser.pendingInviteDays) || 0
      ),
      inviteRewardDaysGranted: Math.max(
        Number(existing.inviteRewardDaysGranted) || 0,
        Number(diskUser.inviteRewardDaysGranted) || 0
      ),
      trialClaimedAt: existing.trialClaimedAt || diskUser.trialClaimedAt,
      inviteCode: existing.inviteCode || diskUser.inviteCode,
      deviceId,
    };
  }

  const inviteCodes = {
    ...(asObject(disk.inviteCodes) || {}),
    ...(asObject(db.inviteCodes) || {}),
  };
  for (const user of Object.values(users)) {
    const row = asObject(user);
    if (row && typeof row.inviteCode === "string" && typeof row.deviceId === "string") {
      inviteCodes[row.inviteCode.toUpperCase()] = row.deviceId;
    }
  }

  const customerDevices = {
    ...(asObject(disk.customerDevices) || {}),
    ...(asObject(db.customerDevices) || {}),
  };

  const earlyReporterDeviceIds = uniqueStrings([
    ...asArray(db.earlyReporterDeviceIds),
    ...asArray(disk.earlyReporterDeviceIds),
  ]);
  const earlyReporterCustomerIds = uniqueStrings([
    ...asArray(db.earlyReporterCustomerIds),
    ...asArray(disk.earlyReporterCustomerIds),
  ]);
  const earlyReporterCount = Math.max(
    Number(db.earlyReporterCount) || 0,
    Number(disk.earlyReporterCount) || 0,
    earlyReporterDeviceIds.length
  );

  return {
    users,
    inviteCodes,
    customerDevices,
    earlyReporterCount,
    earlyReporterDeviceIds,
    earlyReporterCustomerIds,
  };
}

function mergeGrants(dbGrants: unknown, diskGrants: unknown): unknown[] {
  const seen = new Set<string>();
  const out: unknown[] = [];
  for (const grant of [...asArray(dbGrants), ...asArray(diskGrants)]) {
    const row = asObject(grant);
    if (!row) continue;
    const key = `${row.kind}|${row.grantedAt}|${row.fromDeviceId || ""}|${row.days}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(grant);
  }
  return out;
}

function uniqueStrings(values: unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string" || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function emptyGrowth() {
  return {
    users: {},
    inviteCodes: {},
    customerDevices: {},
    earlyReporterCount: 0,
    earlyReporterDeviceIds: [],
    earlyReporterCustomerIds: [],
  };
}

function mergePresence(dbValue: unknown, diskValue: unknown, replace: boolean): unknown {
  const diskDevices = asObject(asObject(diskValue)?.devices) || {};
  if (replace) return { devices: diskDevices };
  const dbDevices = asObject(asObject(dbValue)?.devices) || {};
  return {
    devices: mergeRecordMap(dbDevices, diskDevices, false, newerPresence),
  };
}

function mergeNestedMaps(
  dbValue: unknown,
  diskValue: unknown,
  replace: boolean,
  keys: string[]
): Record<string, unknown> {
  const disk = asObject(diskValue) || {};
  if (replace) {
    const out: Record<string, unknown> = {};
    for (const key of keys) out[key] = asObject(disk[key]) || {};
    return out;
  }
  const db = asObject(dbValue) || {};
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    out[key] = {
      ...(asObject(disk[key]) || {}),
      ...(asObject(db[key]) || {}),
    };
  }
  return out;
}

function mergeTrials(dbValue: unknown, diskValue: unknown, replace: boolean): unknown {
  return mergeNestedMaps(dbValue, diskValue, replace, [
    "fingerprints",
    "emails",
    "processedSubscriptions",
    "consumedCheckouts",
  ]);
}

function mergePhones(dbValue: unknown, diskValue: unknown, replace: boolean): unknown {
  return mergeNestedMaps(dbValue, diskValue, replace, ["hashes", "devices"]);
}

function mergeMapbox(dbValue: unknown, diskValue: unknown, replace: boolean): unknown {
  if (replace) return diskValue ?? { month: "", count: 0 };
  const db = asObject(dbValue);
  const disk = asObject(diskValue);
  if (!disk) return dbValue ?? diskValue;
  if (!db) return diskValue;
  if (db.month === disk.month) {
    return {
      month: db.month,
      count: Math.max(Number(db.count) || 0, Number(disk.count) || 0),
    };
  }
  const dbMonth = typeof db.month === "string" ? db.month : "";
  const diskMonth = typeof disk.month === "string" ? disk.month : "";
  return dbMonth >= diskMonth ? dbValue : diskValue;
}

function mergeStore(
  store: DiskStoreName,
  dbValue: unknown,
  diskValue: unknown,
  replace: boolean,
  sinceMs: number | null
): unknown {
  switch (store) {
    case "pings":
      return mergePings(dbValue, diskValue, replace ? null : sinceMs);
    case "ping-history":
      return mergeHistory(dbValue, diskValue, replace);
    case "trust":
      return mergeRecordMap(dbValue, diskValue, replace, newerByUpdatedAt);
    case "subscribers":
      return mergeRecordMap(dbValue, diskValue, replace, newerByUpdatedAt);
    case "growth":
      return mergeGrowth(dbValue, diskValue, replace);
    case "presence":
      return mergePresence(dbValue, diskValue, replace);
    case "mapbox-usage":
      return mergeMapbox(dbValue, diskValue, replace);
    case "trials":
      return mergeTrials(dbValue, diskValue, replace);
    case "phones":
      return mergePhones(dbValue, diskValue, replace);
    default:
      return diskValue;
  }
}

function subscriberIds(value: unknown): string[] {
  const obj = asObject(value);
  if (!obj) return [];
  return Object.keys(obj).filter((key) => !key.startsWith("email:"));
}

function missingFromDatabase(
  store: DiskStoreName,
  diskValue: unknown,
  dbValue: unknown
): number {
  switch (store) {
    case "pings": {
      const dbIds = new Set(asArray(dbValue).map(pingId).filter(Boolean) as string[]);
      return asArray(diskValue).filter((row) => {
        const id = pingId(row);
        return Boolean(id) && !dbIds.has(id!);
      }).length;
    }
    case "ping-history": {
      const dbKeys = new Set(
        asArray(dbValue).map(historyKey).filter(Boolean) as string[]
      );
      return asArray(diskValue).filter((row) => {
        const key = historyKey(row);
        return Boolean(key) && !dbKeys.has(key!);
      }).length;
    }
    case "trust":
    case "subscribers": {
      const db = asObject(dbValue) || {};
      const ids = store === "subscribers" ? subscriberIds(diskValue) : Object.keys(asObject(diskValue) || {});
      return ids.filter((id) => !(id in db)).length;
    }
    case "growth": {
      const dbUsers = asObject(asObject(dbValue)?.users) || {};
      const diskUsers = asObject(asObject(diskValue)?.users) || {};
      return Object.keys(diskUsers).filter((id) => !(id in dbUsers)).length;
    }
    case "presence": {
      const dbDevices = asObject(asObject(dbValue)?.devices) || {};
      const diskDevices = asObject(asObject(diskValue)?.devices) || {};
      return Object.keys(diskDevices).filter((id) => !(id in dbDevices)).length;
    }
    case "mapbox-usage":
      return dbValue == null && diskValue != null ? 1 : 0;
    case "trials": {
      const db = asObject(dbValue) || {};
      const disk = asObject(diskValue) || {};
      const missingFp = Object.keys(asObject(disk.fingerprints) || {}).filter(
        (id) => !(id in (asObject(db.fingerprints) || {}))
      ).length;
      const missingEmail = Object.keys(asObject(disk.emails) || {}).filter(
        (id) => !(id in (asObject(db.emails) || {}))
      ).length;
      return missingFp + missingEmail;
    }
    case "phones": {
      const dbHashes = asObject(asObject(dbValue)?.hashes) || {};
      const diskHashes = asObject(asObject(diskValue)?.hashes) || {};
      return Object.keys(diskHashes).filter((id) => !(id in dbHashes)).length;
    }
    default:
      return 0;
  }
}

export async function verifyDiskAgainstDatabase(
  snapshot: DiskSnapshot,
  options?: { allowCatchUpDrift?: boolean }
): Promise<StoreCountReport[]> {
  const reports: StoreCountReport[] = [];
  for (const store of Object.keys(DISK_STORE_FILES) as DiskStoreName[]) {
    if (!(store in snapshot.stores)) continue;
    const diskValue = snapshot.stores[store];
    const dbValue = await readDocUnsafe(store);
    const missing = missingFromDatabase(store, diskValue, dbValue);
    const report: StoreCountReport = {
      store,
      disk: countRecords(store, diskValue),
      database: countRecords(store, dbValue),
      missing,
    };
    reports.push(report);
    if (missing > 0 && !options?.allowCatchUpDrift) {
      throw new Error(
        `Migration verification failed for ${store}: ${missing} disk records missing from Postgres`
      );
    }
    if (missing > 0 && options?.allowCatchUpDrift) {
      // Catch-up intentionally skips expired live pings that never reached Postgres.
      if (store !== "pings" && store !== "presence") {
        throw new Error(
          `Catch-up verification failed for ${store}: ${missing} disk records missing from Postgres`
        );
      }
    }
  }

  for (const [fileName, extra] of Object.entries(snapshot.extras)) {
    const dbValue = await readDocUnsafe(`disk-extra:${fileName}`);
    if (dbValue == null) {
      throw new Error(`Migration verification failed for extra file ${fileName}`);
    }
    reports.push({
      store: `disk-extra:${fileName}`,
      disk: extra == null ? 0 : 1,
      database: 1,
      missing: 0,
    });
  }

  return reports;
}

async function importSnapshot(
  client: PoolClient,
  snapshot: DiskSnapshot,
  replace: boolean,
  sinceMs: number | null
): Promise<void> {
  for (const store of Object.keys(DISK_STORE_FILES) as DiskStoreName[]) {
    if (!(store in snapshot.stores)) continue;
    const diskValue = snapshot.stores[store];
    const dbValue = await readDocUnsafe(store, client);
    const next = mergeStore(store, dbValue, diskValue, replace, sinceMs);
    await writeDocUnsafe(store, next, client);
  }
  for (const [fileName, extra] of Object.entries(snapshot.extras)) {
    const key = `disk-extra:${fileName}`;
    const existing = await readDocUnsafe(key, client);
    if (existing == null || replace) {
      await writeDocUnsafe(key, extra, client);
    }
  }
}

export async function migrateDiskToPostgres(): Promise<MigrationReport> {
  const snapshot = loadDiskSnapshot();

  const result = await withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [ADVISORY_LOCK_KEY]);
    await ensureSchema(client);

    const existing = await readMigration(DISK_MIGRATION_ID, client);
    const hasDisk = Boolean(snapshot.dir) && snapshot.files.length > 0;

    if (!existing) {
      if (hasDisk) {
        await importSnapshot(client, snapshot, true, null);
      }
      return {
        imported: hasDisk,
        catchUp: false,
        alreadyApplied: false,
        appliedAt: null as string | null,
      };
    }

    if (hasDisk) {
      const sinceMs = Date.parse(existing.appliedAt);
      await importSnapshot(
        client,
        snapshot,
        false,
        Number.isFinite(sinceMs) ? sinceMs : Date.now()
      );
      return {
        imported: false,
        catchUp: true,
        alreadyApplied: true,
        appliedAt: existing.appliedAt,
      };
    }

    return {
      imported: false,
      catchUp: false,
      alreadyApplied: true,
      appliedAt: existing.appliedAt,
    };
  });

  const stores = await verifyDiskAgainstDatabase(snapshot, {
    allowCatchUpDrift: result.catchUp,
  });

  if (!result.alreadyApplied) {
    await writeMigration(DISK_MIGRATION_ID, {
      dataDir: snapshot.dir,
      files: snapshot.files,
      stores,
      extras: Object.keys(snapshot.extras),
    });
  } else if (result.catchUp) {
    await writeMigration(`${DISK_MIGRATION_ID}:catchup`, {
      dataDir: snapshot.dir,
      files: snapshot.files,
      stores,
      at: new Date().toISOString(),
    });
  }

  return {
    dataDir: snapshot.dir,
    imported: result.imported,
    catchUp: result.catchUp,
    alreadyApplied: result.alreadyApplied,
    stores,
    extras: Object.keys(snapshot.extras),
  };
}
