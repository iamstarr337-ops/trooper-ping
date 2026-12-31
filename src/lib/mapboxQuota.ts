/**
 * Shared monthly Mapbox request budget for Directions + Geocoding.
 *
 * Hard cap defaults to 95,000 (`MAPBOX_MONTHLY_CAP`) so usage stays inside
 * Mapbox's free monthly allotment and cannot silently run up a bill.
 * The counter is keyed by UTC month (`YYYY-MM`) and persisted in Postgres.
 */

import { withDocLock } from "./appStore";

export const DEFAULT_MAPBOX_MONTHLY_CAP = 95_000;

interface UsageFile {
  month: string;
  count: number;
}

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

export function emptyMapboxUsage(month = utcMonthKey()): UsageFile {
  return { month, count: 0 };
}

function parseUsage(raw: unknown, month: string): UsageFile {
  if (
    !raw ||
    typeof raw !== "object" ||
    typeof (raw as UsageFile).month !== "string" ||
    !/^\d{4}-\d{2}$/.test((raw as UsageFile).month) ||
    !Number.isFinite((raw as UsageFile).count)
  ) {
    return emptyMapboxUsage(month);
  }
  const parsed = raw as UsageFile;
  if (parsed.month !== month) return emptyMapboxUsage(month);
  return {
    month: parsed.month,
    count: Math.max(0, Math.floor(Number(parsed.count))),
  };
}

export interface MapboxQuotaSnapshot {
  month: string;
  used: number;
  cap: number;
  remaining: number;
  capped: boolean;
}

export async function mapboxQuotaSnapshot(): Promise<MapboxQuotaSnapshot> {
  const month = utcMonthKey();
  const usage = await withDocLock("mapbox-usage", (current) => {
    const next = parseUsage(current, month);
    return { next, result: next };
  });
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

export async function mapboxQuotaAvailable(): Promise<boolean> {
  return !(await mapboxQuotaSnapshot()).capped;
}

/**
 * Reserve one Mapbox request against this UTC month.
 * Returns false when the hard cap is already reached — callers must fall back.
 * Throws if the counter cannot be persisted.
 */
export async function consumeMapboxQuota(): Promise<boolean> {
  const month = utcMonthKey();
  const cap = mapboxMonthlyCap();
  return withDocLock("mapbox-usage", (current) => {
    const usage = parseUsage(current, month);
    if (usage.count >= cap) {
      return { next: usage, result: false };
    }
    usage.count += 1;
    return { next: usage, result: true };
  });
}
