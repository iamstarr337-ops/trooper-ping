/**
 * Postgres access for TrooperPing.
 * Uses DATABASE_URL (Neon pooled connection string in production).
 * Fail closed: missing URL or query errors throw; callers must not invent empty data.
 */

import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

export class DatabaseError extends Error {
  readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "DatabaseError";
    this.cause = cause;
  }
}

const GLOBAL_POOL_KEY = "__trooperPingPgPool";

type GlobalPool = typeof globalThis & {
  [GLOBAL_POOL_KEY]?: Pool;
};

function isLocalDatabaseUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1"
    );
  } catch {
    return false;
  }
}

/** Strip libpq params that node-postgres does not implement. */
export function normalizeDatabaseUrl(raw: string): string {
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    parsed.searchParams.delete("channel_binding");
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

export function requireDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL;
  if (!raw || !raw.trim()) {
    throw new DatabaseError(
      "DATABASE_URL is not set. TrooperPing stores persistent data in Postgres."
    );
  }
  return normalizeDatabaseUrl(raw);
}

export function databaseUrlLooksPooled(url = process.env.DATABASE_URL || ""): boolean {
  try {
    const host = new URL(url).hostname;
    return host.includes("-pooler") || isLocalDatabaseUrl(url);
  } catch {
    return false;
  }
}

function createPool(): Pool {
  const connectionString = requireDatabaseUrl();
  const local = isLocalDatabaseUrl(connectionString);
  const pool = new Pool({
    connectionString,
    // Neon already pools; keep the app pool tiny and release idle clients
    // quickly so Free-plan compute can scale to zero.
    max: 8,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
    allowExitOnIdle: false,
    ssl: local ? undefined : { rejectUnauthorized: true },
  });
  pool.on("error", (error) => {
    console.error("[db] idle client error", error instanceof Error ? error.message : error);
  });
  return pool;
}

export function getPool(): Pool {
  const g = globalThis as GlobalPool;
  if (!g[GLOBAL_POOL_KEY]) {
    g[GLOBAL_POOL_KEY] = createPool();
  }
  return g[GLOBAL_POOL_KEY]!;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  try {
    return await getPool().query<T>(text, params);
  } catch (error) {
    throw new DatabaseError(
      error instanceof Error ? error.message : "database_query_failed",
      error
    );
  }
}

export async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  let client: PoolClient;
  try {
    client = await getPool().connect();
  } catch (error) {
    throw new DatabaseError(
      error instanceof Error ? error.message : "database_connect_failed",
      error
    );
  }
  try {
    return await fn(client);
  } catch (error) {
    if (error instanceof DatabaseError) throw error;
    throw new DatabaseError(
      error instanceof Error ? error.message : "database_query_failed",
      error
    );
  } finally {
    client.release();
  }
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  return withClient(async (client) => {
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* ignore rollback failure */
      }
      if (error instanceof DatabaseError) throw error;
      throw new DatabaseError(
        error instanceof Error ? error.message : "database_transaction_failed",
        error
      );
    }
  });
}

export async function closePool(): Promise<void> {
  const g = globalThis as GlobalPool;
  const pool = g[GLOBAL_POOL_KEY];
  if (!pool) return;
  g[GLOBAL_POOL_KEY] = undefined;
  await pool.end();
}
