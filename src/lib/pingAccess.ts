/**
 * Public ping visibility: drop demo seeds, delay live pins for free users.
 */

import { isDemoLivePing } from "./demoReports";
import { demoModeEnabled } from "./demoMode";
import { pingFreshnessAt, type Ping } from "./types";

export const FREE_PING_DELAY_MS = 15 * 60 * 1000;

export const EMPTY_NEARBY_HEADER = "No reports nearby";
export const EMPTY_NEARBY_DETAIL =
  "No trooper reports nearby — be the first to ping";

export function isPublicLivePing(
  ping: {
    lat: number;
    lng: number;
    demo?: boolean;
    reporterId?: string;
  },
  opts?: { demoMode?: boolean }
): boolean {
  const demoMode = opts?.demoMode ?? demoModeEnabled();
  if (demoMode) return true;
  return !isDemoLivePing(ping);
}

export function filterPublicLivePings<T extends {
  lat: number;
  lng: number;
  demo?: boolean;
  reporterId?: string;
}>(pings: T[], opts?: { demoMode?: boolean }): T[] {
  return pings.filter((ping) => isPublicLivePing(ping, opts));
}

export function pingAgeMs(
  ping: { createdAt: string; freshAt?: string },
  now = Date.now()
): number {
  const t = Date.parse(pingFreshnessAt(ping));
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, now - t);
}

/** Free users may only receive pings that are at least 15 minutes old. */
export function isFreeDelayedPing(
  ping: { createdAt: string; freshAt?: string },
  now = Date.now()
): boolean {
  return pingAgeMs(ping, now) >= FREE_PING_DELAY_MS;
}

export function filterPingsForViewer(
  pings: Ping[],
  subscribed: boolean,
  now = Date.now()
): Ping[] {
  if (subscribed) return pings;
  return pings
    .filter((ping) => isFreeDelayedPing(ping, now))
    .map((ping) => ({ ...ping, delayed: true }));
}

export function nearbyHeaderStatus(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return EMPTY_NEARBY_HEADER;
  const n = Math.floor(count);
  return `${n} nearby`;
}

export function nearbyStatusDetail(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return EMPTY_NEARBY_DETAIL;
  const n = Math.floor(count);
  return `${n} trooper${n === 1 ? "" : "s"} nearby`;
}
