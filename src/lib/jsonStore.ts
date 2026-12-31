/**
 * Small JSON-file store helper. All data/*.json access for trials, phone
 * hashes, and related abuse-prevention records goes through this module so
 * the persistence layer can later move to Postgres without touching callers.
 *
 * Render free disks are ephemeral — same limitation as the other JSON stores.
 */

import fs from "fs";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "data");

export function dataFilePath(filename: string): string {
  return path.join(DATA_DIR, filename);
}

export function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function readJsonFile<T>(filename: string, fallback: T): T {
  ensureDataDir();
  const file = dataFilePath(filename);
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify(fallback, null, 2), "utf8");
    return fallback;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeJsonFile(filename: string, data: unknown): void {
  ensureDataDir();
  fs.writeFileSync(dataFilePath(filename), JSON.stringify(data, null, 2), "utf8");
}
