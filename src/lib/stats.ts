/**
 * Honest public stats for social-proof badges.
 * Counts come from real presence heartbeats and real ping reports only.
 */

import { CAMERA_STATE_COUNT } from "./cameras/types";
import { isDemoHistoryPing, isDemoLivePing } from "./demoReports";
import { distanceKm } from "./geo";
import { getPingHistory } from "./pingHistory";
import { countActiveNearby } from "./presence";
import { getStoredPingsForStats } from "./store";
import { stateFromLatLng } from "./usState";

export const STATS_CACHE_MS = 30_000;
export const REPORTS_NEARBY_MILES = 100;
export const REPORTS_NEARBY_KM = REPORTS_NEARBY_MILES * 1.609344;
export const REPORTS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface PublicStats {
  activeNearby: number;
  reportsLast7Days: number;
  cameraStates: number;
}

interface CacheEntry {
  stats: PublicStats;
  exp: number;
}

const cache = new Map<string, CacheEntry>();

function cacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

function inLast7Days(iso: string, now: number): boolean {
  const t = Date.parse(iso);
  return Number.isFinite(t) && now - t <= REPORTS_WINDOW_MS && t <= now + 60_000;
}

function reportMatchesNearby(
  reportLat: number,
  reportLng: number,
  originLat: number,
  originLng: number,
  originState: string | null
): boolean {
  if (originState) {
    return stateFromLatLng(reportLat, reportLng) === originState;
  }
  return distanceKm(originLat, originLng, reportLat, reportLng) <= REPORTS_NEARBY_KM;
}

export async function countReportsLast7Days(
  lat: number,
  lng: number,
  now = Date.now()
): Promise<number> {
  const originState = stateFromLatLng(lat, lng);
  let count = 0;

  for (const ping of await getStoredPingsForStats()) {
    if (isDemoLivePing(ping)) continue;
    if (!inLast7Days(ping.createdAt, now)) continue;
    if (reportMatchesNearby(ping.lat, ping.lng, lat, lng, originState)) {
      count += 1;
    }
  }

  for (const row of await getPingHistory()) {
    if (isDemoHistoryPing(row)) continue;
    if (!inLast7Days(row.createdAt, now)) continue;
    if (reportMatchesNearby(row.lat, row.lng, lat, lng, originState)) {
      count += 1;
    }
  }

  return count;
}

export async function getPublicStats(
  lat: number,
  lng: number,
  now = Date.now()
): Promise<PublicStats> {
  const key = cacheKey(lat, lng);
  const hit = cache.get(key);
  if (hit && hit.exp > now) return hit.stats;

  const stats: PublicStats = {
    activeNearby: await countActiveNearby(lat, lng, now),
    reportsLast7Days: await countReportsLast7Days(lat, lng, now),
    cameraStates: CAMERA_STATE_COUNT,
  };

  if (cache.size > 400) {
    cache.forEach((entry, entryKey) => {
      if (entry.exp <= now) cache.delete(entryKey);
    });
  }
  cache.set(key, { stats, exp: now + STATS_CACHE_MS });
  return stats;
}
