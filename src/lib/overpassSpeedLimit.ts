/**
 * Server-only OSM posted-limit lookup via Overpass.
 * Cached by ~50 m grid; callers must still rate-limit clients.
 */

import { NAV_USER_AGENT } from "@/lib/navigation";
import { metersBetween } from "@/lib/gpsSpeed";
import {
  mphFromOsmMaxspeed,
  speedLimitGridKey,
} from "@/lib/speedLimit";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const OVERPASS_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FAIL_TTL_MS = 60_000;
const CACHE_MAX = 2000;
const OVERPASS_MIN_INTERVAL_MS = 1000;
const SEARCH_RADIUS_M = 25;

interface CacheEntry {
  mph: number | null;
  exp: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<number | null>>();
let lastOverpassAt = 0;
let overpassChain: Promise<unknown> = Promise.resolve();

interface OverpassGeomPoint {
  lat?: number;
  lon?: number;
}

interface OverpassWay {
  type?: string;
  tags?: { maxspeed?: string; highway?: string };
  geometry?: OverpassGeomPoint[];
}

interface OverpassResponse {
  elements?: OverpassWay[];
}

function remember(key: string, mph: number | null, ttlMs: number) {
  if (cache.size >= CACHE_MAX) {
    const now = Date.now();
    cache.forEach((entry, entryKey) => {
      if (entry.exp <= now) cache.delete(entryKey);
    });
  }
  while (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest == null) break;
    cache.delete(oldest);
  }
  cache.set(key, { mph, exp: Date.now() + ttlMs });
}

function readCache(key: string): number | null | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.exp <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, hit);
  return hit.mph;
}

function wayDistanceMeters(
  lat: number,
  lng: number,
  geometry: OverpassGeomPoint[] | undefined
): number {
  if (!geometry || geometry.length === 0) return Infinity;
  let best = Infinity;
  for (const point of geometry) {
    const plat = Number(point.lat);
    const plng = Number(point.lon);
    if (!Number.isFinite(plat) || !Number.isFinite(plng)) continue;
    best = Math.min(best, metersBetween(lat, lng, plat, plng));
  }
  if (geometry.length === 1) return best;

  for (let i = 1; i < geometry.length; i++) {
    const a = geometry[i - 1];
    const b = geometry[i];
    const alat = Number(a.lat);
    const alng = Number(a.lon);
    const blat = Number(b.lat);
    const blng = Number(b.lon);
    if (
      !Number.isFinite(alat) ||
      !Number.isFinite(alng) ||
      !Number.isFinite(blat) ||
      !Number.isFinite(blng)
    ) {
      continue;
    }
    best = Math.min(best, distanceToSegmentMeters(lat, lng, alat, alng, blat, blng));
  }
  return best;
}

function distanceToSegmentMeters(
  lat: number,
  lng: number,
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const mLat = 111_320;
  const mLng = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ax = (lng1 - lng) * mLng;
  const ay = (lat1 - lat) * mLat;
  const bx = (lng2 - lng) * mLng;
  const by = (lat2 - lat) * mLat;
  const abx = bx - ax;
  const aby = by - ay;
  const ab2 = abx * abx + aby * aby;
  let t = 0;
  if (ab2 > 0) {
    t = Math.min(1, Math.max(0, (-ax * abx + -ay * aby) / ab2));
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return Math.hypot(cx, cy);
}

function nearestPostedMph(
  lat: number,
  lng: number,
  ways: OverpassWay[]
): number | null {
  let bestDist = Infinity;
  let bestWay: OverpassWay | null = null;
  for (const way of ways) {
    if (way.type && way.type !== "way") continue;
    const dist = wayDistanceMeters(lat, lng, way.geometry);
    if (dist < bestDist) {
      bestDist = dist;
      bestWay = way;
    }
  }
  if (!bestWay || bestDist > SEARCH_RADIUS_M + 8) return null;
  return mphFromOsmMaxspeed(bestWay.tags?.maxspeed);
}

async function fetchOverpass(lat: number, lng: number): Promise<number | null> {
  const query =
    `[out:json][timeout:8];` +
    `way(around:${SEARCH_RADIUS_M},${lat.toFixed(6)},${lng.toFixed(6)})` +
    `[highway][maxspeed];` +
    `out tags geom;`;

  const res = await fetch(OVERPASS_URL, {
    method: "POST",
    headers: {
      "User-Agent": NAV_USER_AGENT,
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    body: `data=${encodeURIComponent(query)}`,
    cache: "no-store",
    signal: AbortSignal.timeout(OVERPASS_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`overpass_http_${res.status}`);
  }
  const payload = (await res.json()) as OverpassResponse;
  return nearestPostedMph(lat, lng, payload.elements || []);
}

function scheduleOverpass(lat: number, lng: number): Promise<number | null> {
  const run = overpassChain.then(async () => {
    const wait = Math.max(
      0,
      OVERPASS_MIN_INTERVAL_MS - (Date.now() - lastOverpassAt)
    );
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    lastOverpassAt = Date.now();
    return fetchOverpass(lat, lng);
  });
  overpassChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/** Posted mph near a point, or null when OSM has no usable maxspeed. */
export async function lookupOsmSpeedLimitMph(
  lat: number,
  lng: number
): Promise<number | null> {
  const key = speedLimitGridKey(lat, lng);
  const cached = readCache(key);
  if (cached !== undefined) return cached;

  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    try {
      const mph = await scheduleOverpass(lat, lng);
      remember(key, mph, CACHE_TTL_MS);
      return mph;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "overpass_error";
      console.error("[speed-limit] overpass", detail);
      remember(key, null, FAIL_TTL_MS);
      return null;
    }
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, job);
  return job;
}
