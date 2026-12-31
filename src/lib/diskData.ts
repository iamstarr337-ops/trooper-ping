/**
 * Read legacy JSON stores from the Render disk (or local data/).
 * Corrupt files throw so migration cannot silently drop records.
 */

import fs from "fs";
import path from "path";

export const DISK_STORE_FILES = {
  pings: "pings.json",
  "ping-history": "ping-history.json",
  trust: "trust.json",
  subscribers: "subscribers.json",
  growth: "growth.json",
  presence: "presence.json",
  "mapbox-usage": "mapbox-usage.json",
  trials: "trials.json",
  phones: "phones.json",
} as const;

export type DiskStoreName = keyof typeof DISK_STORE_FILES;

export class DiskDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DiskDataError";
  }
}

function unique(paths: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of paths) {
    const resolved = path.resolve(item);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    out.push(resolved);
  }
  return out;
}

export function candidateDataDirs(): string[] {
  const dirs: string[] = [];
  if (process.env.DATA_DIR && process.env.DATA_DIR.trim()) {
    dirs.push(process.env.DATA_DIR.trim());
  }
  dirs.push(path.join(process.cwd(), "data"));
  dirs.push("/opt/render/project/src/data");
  return unique(dirs);
}

export function resolveDataDir(): string | null {
  for (const dir of candidateDataDirs()) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        const names = fs.readdirSync(dir);
        const hasStore = names.some(
          (name) =>
            name.endsWith(".json") &&
            name !== "camera-feeds-ms-tn.json"
        );
        if (hasStore) return dir;
      }
    } catch (error) {
      throw new DiskDataError(
        `Unable to inspect data directory ${dir}: ${
          error instanceof Error ? error.message : "unknown"
        }`
      );
    }
  }
  return null;
}

export function diskStorePath(dir: string, fileName: string): string {
  return path.join(dir, fileName);
}

export function readDiskJson(filePath: string): unknown {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    throw new DiskDataError(
      `Unable to read ${filePath}: ${error instanceof Error ? error.message : "unknown"}`
    );
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    throw new DiskDataError(
      `Corrupt JSON in ${filePath}: ${error instanceof Error ? error.message : "parse_failed"}`
    );
  }
}

export interface DiskSnapshot {
  dir: string | null;
  stores: Partial<Record<DiskStoreName, unknown>>;
  extras: Record<string, unknown>;
  files: string[];
}

export function loadDiskSnapshot(): DiskSnapshot {
  const dir = resolveDataDir();
  if (!dir) {
    return { dir: null, stores: {}, extras: {}, files: [] };
  }

  const stores: Partial<Record<DiskStoreName, unknown>> = {};
  const extras: Record<string, unknown> = {};
  const files: string[] = [];
  const known = new Set<string>(Object.values(DISK_STORE_FILES));

  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch (error) {
    throw new DiskDataError(
      `Unable to list ${dir}: ${error instanceof Error ? error.message : "unknown"}`
    );
  }

  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const filePath = diskStorePath(dir, name);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch (error) {
      throw new DiskDataError(
        `Unable to stat ${filePath}: ${error instanceof Error ? error.message : "unknown"}`
      );
    }
    if (!stat.isFile()) continue;
    files.push(name);
    const parsed = readDiskJson(filePath);
    const knownEntry = (
      Object.entries(DISK_STORE_FILES) as Array<[DiskStoreName, string]>
    ).find(([, fileName]) => fileName === name);
    if (knownEntry) {
      stores[knownEntry[0]] = parsed;
    } else if (!known.has(name)) {
      extras[name] = parsed;
    }
  }

  return { dir, stores, extras, files };
}

export function countRecords(store: DiskStoreName, value: unknown): number {
  if (value == null) return 0;
  switch (store) {
    case "pings":
    case "ping-history":
      return Array.isArray(value) ? value.length : 0;
    case "trust":
      return value && typeof value === "object" && !Array.isArray(value)
        ? Object.keys(value as object).length
        : 0;
    case "subscribers": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
      return Object.keys(value as object).filter((key) => !key.startsWith("email:"))
        .length;
    }
    case "growth": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
      const users = (value as { users?: unknown }).users;
      return users && typeof users === "object" && !Array.isArray(users)
        ? Object.keys(users as object).length
        : 0;
    }
    case "presence": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
      const devices = (value as { devices?: unknown }).devices;
      return devices && typeof devices === "object" && !Array.isArray(devices)
        ? Object.keys(devices as object).length
        : 0;
    }
    case "mapbox-usage":
      return value && typeof value === "object" ? 1 : 0;
    case "trials": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
      const fingerprints = (value as { fingerprints?: unknown }).fingerprints;
      const emails = (value as { emails?: unknown }).emails;
      const fp =
        fingerprints && typeof fingerprints === "object" && !Array.isArray(fingerprints)
          ? Object.keys(fingerprints as object).length
          : 0;
      const em =
        emails && typeof emails === "object" && !Array.isArray(emails)
          ? Object.keys(emails as object).length
          : 0;
      return fp + em;
    }
    case "phones": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
      const hashes = (value as { hashes?: unknown }).hashes;
      return hashes && typeof hashes === "object" && !Array.isArray(hashes)
        ? Object.keys(hashes as object).length
        : 0;
    }
    default:
      return 0;
  }
}
