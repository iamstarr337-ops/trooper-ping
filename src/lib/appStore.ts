/**
 * JSON-document persistence in Postgres.
 * Each former disk file is one row in app_store, locked per write.
 */

import type { PoolClient } from "pg";
import { DatabaseError, query, withTransaction } from "./db";

export const STORE_KEYS = [
  "pings",
  "ping-history",
  "trust",
  "subscribers",
  "growth",
  "presence",
  "mapbox-usage",
  "trials",
  "phones",
] as const;

export type StoreKey = (typeof STORE_KEYS)[number] | `disk-extra:${string}`;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_store (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  details JSONB NOT NULL DEFAULT '{}'::jsonb
);
`;

async function ensureReady(): Promise<void> {
  const { ensureDatabaseReady } = await import("./dbBoot");
  await ensureDatabaseReady();
}

export async function ensureSchema(client?: PoolClient): Promise<void> {
  if (client) {
    await client.query(SCHEMA_SQL);
    return;
  }
  await query(SCHEMA_SQL);
}

export async function readDocUnsafe<T>(
  key: string,
  client?: PoolClient
): Promise<T | null> {
  const runner = client
    ? client.query.bind(client)
    : query;
  const result = await runner<{ value: T }>(
    "SELECT value FROM app_store WHERE key = $1",
    [key]
  );
  if (result.rowCount === 0) return null;
  return result.rows[0].value;
}

export async function writeDocUnsafe(
  key: string,
  value: unknown,
  client?: PoolClient
): Promise<void> {
  const runner = client ? client.query.bind(client) : query;
  await runner(
    `INSERT INTO app_store (key, value, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, JSON.stringify(value)]
  );
}

export async function readDoc<T>(key: StoreKey): Promise<T | null> {
  await ensureReady();
  return readDocUnsafe<T>(key);
}

export async function writeDoc(key: StoreKey, value: unknown): Promise<void> {
  await ensureReady();
  await writeDocUnsafe(key, value);
}

export async function withDocLock<T>(
  key: StoreKey,
  mutator: (
    current: unknown | null
  ) => { next: unknown; result: T } | Promise<{ next: unknown; result: T }>
): Promise<T> {
  await ensureReady();
  return withTransaction(async (client) => {
    await client.query(
      `INSERT INTO app_store (key, value, updated_at)
       VALUES ($1, 'null'::jsonb, NOW())
       ON CONFLICT (key) DO NOTHING`,
      [key]
    );
    const locked = await client.query<{ value: unknown }>(
      "SELECT value FROM app_store WHERE key = $1 FOR UPDATE",
      [key]
    );
    if (locked.rowCount === 0) {
      throw new DatabaseError(`store_row_missing:${key}`);
    }
    const current = locked.rows[0].value;
    const normalizedCurrent = current === null ? null : current;
    const { next, result } = await mutator(normalizedCurrent);
    await client.query(
      `UPDATE app_store SET value = $2::jsonb, updated_at = NOW() WHERE key = $1`,
      [key, JSON.stringify(next)]
    );
    return result;
  });
}

export async function readMigration(
  id: string,
  client?: PoolClient
): Promise<{ appliedAt: string; details: unknown } | null> {
  const runner = client ? client.query.bind(client) : query;
  const result = await runner<{ applied_at: Date; details: unknown }>(
    "SELECT applied_at, details FROM app_migrations WHERE id = $1",
    [id]
  );
  if (result.rowCount === 0) return null;
  return {
    appliedAt: result.rows[0].applied_at.toISOString(),
    details: result.rows[0].details,
  };
}

export async function writeMigration(
  id: string,
  details: unknown,
  client?: PoolClient
): Promise<void> {
  const runner = client ? client.query.bind(client) : query;
  await runner(
    `INSERT INTO app_migrations (id, applied_at, details)
     VALUES ($1, NOW(), $2::jsonb)
     ON CONFLICT (id) DO UPDATE
       SET applied_at = NOW(), details = EXCLUDED.details`,
    [id, JSON.stringify(details)]
  );
}

export async function listStoreKeys(client?: PoolClient): Promise<string[]> {
  const runner = client ? client.query.bind(client) : query;
  const result = await runner<{ key: string }>("SELECT key FROM app_store ORDER BY key");
  return result.rows.map((row) => row.key);
}
