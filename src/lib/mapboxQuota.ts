/**
 * Shared monthly Mapbox request budget for Directions + Geocoding.
 *
 * Hard cap defaults to 95,000 (`MAPBOX_MONTHLY_CAP`) so usage stays inside
 * Mapbox's free monthly allotment and cannot silently run up a bill.
 * The counter is keyed by UTC month (`YYYY-MM`) and persisted next to the
 * other JSON stores. Render free disks are ephemeral, so a restart can
 * reset the file; the in-memory copy still enforces the cap for the life
 * of the process.
 */

import fs from "fs";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "mapbox-usage.json");

export const DEFAULT_MAPBOX_MONTHLY_CAP = 95_000;

interface UsageFile {
  month: string;
  count: number;
}

let memory: UsageFile | null = null;

export function mapboxMonthlyCap(): number {
  const raw = Number(process.env.MAPBOX_MONTHLY_CAP);
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return DEFAULT_MAPBOX_MONTHLY_CAP;
}

/** UTC calendar month, e.g. `2026-12`. */
export function utcMonthKey(now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function emptyUsage(month = utcMonthKey()): UsageFile {
  return { month, count: 0 };
}

function readDisk(): UsageFile | null {
  try {
    if (!fs.existsSync(DATA_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) as Partial<UsageFile>;
    if (
      !parsed ||
      typeof parsed.month !== "string" ||
      !/^\d{4}-\d{2}$/.test(parsed.month) ||
      !Number.isFinite(parsed.count)
    ) {
      return null;
    }
    return {
      month: parsed.month,
      count: Math.max(0, Math.floor(Number(parsed.count))),
    };
  } catch {
    return null;
  }
}

function writeDisk(usage: UsageFile): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(usage, null, 2), "utf8");
  } catch (error) {
    console.error("[mapbox-quota] persist failed", error);
  }
}

function loadUsage(): UsageFile {
  const month = utcMonthKey();
  if (memory && memory.month === month) return memory;

  const disk = readDisk();
  if (disk && disk.month === month) {
    memory = disk;
    return memory;
  }

  memory = emptyUsage(month);
  writeDisk(memory);
  return memory;
}

export interface MapboxQuotaSnapshot {
  month: string;
  used: number;
  cap: number;
  remaining: number;
  capped: boolean;
}

export function mapboxQuotaSnapshot(): MapboxQuotaSnapshot {
  const usage = loadUsage();
  const cap = mapboxMonthlyCap();
  const remaining = Math.max(0, cap - usage.count);
  return {
    month: usage.month,
    used: usage.count,
    cap,
    remaining,
    capped: usage.count >= cap,
  };
}

export function mapboxQuotaAvailable(): boolean {
  return !mapboxQuotaSnapshot().capped;
}

/**
 * Reserve one Mapbox request against this UTC month.
 * Returns false when the hard cap is already reached — callers must fall back.
 */
export function consumeMapboxQuota(): boolean {
  const usage = loadUsage();
  const cap = mapboxMonthlyCap();
  if (usage.count >= cap) return false;
  usage.count += 1;
  memory = usage;
  writeDisk(usage);
  return true;
}
