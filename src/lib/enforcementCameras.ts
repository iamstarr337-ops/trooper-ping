/**
 * Fixed enforcement cameras from OpenStreetMap / Overpass.
 * Speed, red-light, and school-zone cameras only. Never counted as trooper pings.
 */

import { NAV_USER_AGENT } from "@/lib/navigation";

export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
export const ENFORCEMENT_CACHE_MS = 24 * 60 * 60 * 1000;
export const ENFORCEMENT_FAIL_TTL_MS = 60_000;
export const ENFORCEMENT_MAX_BBOX_DEG = 2.5;

export type EnforcementKind = "speed" | "red_light" | "school_zone";

export interface EnforcementCamera {
  id: string;
  lat: number;
  lng: number;
  kind: EnforcementKind;
  name: string;
  source: string;
  attribution: string;
  osmType: "node" | "relation";
  osmId: number;
}

export interface EnforcementBbox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

interface CacheEntry {
  cameras: EnforcementCamera[];
  exp: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<EnforcementCamera[]>>();

const OVERPASS_URLS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

const SPEED_ENFORCEMENT = new Set(["maxspeed", "average_speed"]);
const RED_LIGHT_ENFORCEMENT = new Set(["traffic_signals", "red_light_camera"]);

export function enforcementKindLabel(kind: EnforcementKind): string {
  if (kind === "red_light") return "Red-light camera";
  if (kind === "school_zone") return "School-zone speed camera";
  return "Speed camera";
}

function tagBlob(tags: Record<string, string> | undefined): string {
  if (!tags) return "";
  return Object.entries(tags)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ")
    .toLowerCase();
}

export function isAlprOrPlateReader(
  tags: Record<string, string> | undefined
): boolean {
  if (!tags) return false;
  const blob = tagBlob(tags);
  if (/\b(flock|alpr|anpr)\b/.test(blob)) return true;
  const cameraType = (tags["camera:type"] || "").toLowerCase();
  if (cameraType === "alpr" || cameraType === "anpr") return true;
  const surveillanceType = (tags["surveillance:type"] || "").toLowerCase();
  if (surveillanceType === "alpr" || surveillanceType === "anpr") return true;
  return false;
}

export function isSchoolZoneTags(
  tags: Record<string, string> | undefined
): boolean {
  if (!tags) return false;
  const blob = tagBlob(tags);
  if (blob.includes("school")) return true;
  const zone = (tags["zone:maxspeed"] || tags.zone || "").toLowerCase();
  return zone.includes("school");
}

export function classifyEnforcementTags(
  tags: Record<string, string> | undefined
): EnforcementKind | null {
  if (!tags || isAlprOrPlateReader(tags)) return null;
  const highway = (tags.highway || "").toLowerCase();
  const enforcement = (tags.enforcement || "").toLowerCase();
  const type = (tags.type || "").toLowerCase();

  const redLight =
    RED_LIGHT_ENFORCEMENT.has(enforcement) ||
    tags.red_light_camera === "yes" ||
    highway === "red_light_camera";
  const speed =
    highway === "speed_camera" || SPEED_ENFORCEMENT.has(enforcement);

  if (!redLight && !speed) {
    if (type === "enforcement") return null;
    return null;
  }
  if (isSchoolZoneTags(tags) && (speed || highway === "speed_camera")) {
    return "school_zone";
  }
  if (redLight && !speed) return "red_light";
  if (speed) return "speed";
  return redLight ? "red_light" : null;
}

function cameraName(kind: EnforcementKind, tags: Record<string, string>): string {
  const named = (tags.name || tags.ref || tags.operator || "").trim();
  if (named && !isAlprOrPlateReader(tags)) return named;
  return enforcementKindLabel(kind);
}

function pointFromElement(el: {
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
}): { lat: number; lng: number } | null {
  const lat = Number.isFinite(el.lat) ? el.lat : el.center?.lat;
  const lng = Number.isFinite(el.lon) ? el.lon : el.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat: lat as number, lng: lng as number };
}

export function camerasFromOverpassElements(
  elements: Array<{
    type?: string;
    id?: number;
    lat?: number;
    lon?: number;
    center?: { lat?: number; lon?: number };
    tags?: Record<string, string>;
  }>
): EnforcementCamera[] {
  const out: EnforcementCamera[] = [];
  const seen = new Set<string>();
  for (const el of elements) {
    if (el.type !== "node" && el.type !== "relation") continue;
    if (!Number.isFinite(el.id)) continue;
    const kind = classifyEnforcementTags(el.tags);
    if (!kind) continue;
    const point = pointFromElement(el);
    if (!point) continue;
    const id = `osm-${el.type}-${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const tags = el.tags || {};
    out.push({
      id,
      lat: point.lat,
      lng: point.lng,
      kind,
      name: cameraName(kind, tags),
      source: "OpenStreetMap",
      attribution: OSM_ATTRIBUTION,
      osmType: el.type,
      osmId: el.id as number,
    });
  }
  return out;
}

export function bboxCacheKey(bbox: EnforcementBbox): string {
  const round = (n: number) => n.toFixed(2);
  return [
    round(bbox.minLat),
    round(bbox.minLng),
    round(bbox.maxLat),
    round(bbox.maxLng),
  ].join(",");
}

export function isValidEnforcementBbox(bbox: EnforcementBbox): boolean {
  const { minLat, maxLat, minLng, maxLng } = bbox;
  if (![minLat, maxLat, minLng, maxLng].every(Number.isFinite)) return false;
  if (minLat < -90 || maxLat > 90 || minLat >= maxLat) return false;
  if (minLng < -180 || maxLng > 180 || minLng >= maxLng) return false;
  return true;
}

export function clampEnforcementBbox(bbox: EnforcementBbox): EnforcementBbox {
  const latSpan = bbox.maxLat - bbox.minLat;
  const lngSpan = bbox.maxLng - bbox.minLng;
  const latPad = Math.max(0, (latSpan - ENFORCEMENT_MAX_BBOX_DEG) / 2);
  const lngPad = Math.max(0, (lngSpan - ENFORCEMENT_MAX_BBOX_DEG) / 2);
  return {
    minLat: bbox.minLat + latPad,
    maxLat: bbox.maxLat - latPad,
    minLng: bbox.minLng + lngPad,
    maxLng: bbox.maxLng - lngPad,
  };
}

export function overpassQueryForBbox(bbox: EnforcementBbox): string {
  const box = `${bbox.minLat},${bbox.minLng},${bbox.maxLat},${bbox.maxLng}`;
  return (
    `[out:json][timeout:25];(` +
    `node["highway"="speed_camera"](${box});` +
    `node["highway"="red_light_camera"](${box});` +
    `relation["type"="enforcement"]["enforcement"~"maxspeed|average_speed|traffic_signals|red_light_camera"](${box});` +
    `);out tags center;`
  );
}

async function fetchOverpass(query: string): Promise<unknown> {
  let lastError: Error | null = null;
  for (const url of OVERPASS_URLS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "User-Agent": NAV_USER_AGENT,
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: `data=${encodeURIComponent(query)}`,
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        lastError = new Error(`overpass_http_${res.status}`);
        continue;
      }
      return await res.json();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("overpass_error");
    }
  }
  throw lastError ?? new Error("overpass_unavailable");
}

export async function lookupEnforcementCameras(
  bbox: EnforcementBbox,
  now = Date.now()
): Promise<{ cameras: EnforcementCamera[]; cached: boolean; error?: string }> {
  if (!isValidEnforcementBbox(bbox)) {
    return { cameras: [], cached: false, error: "invalid_bbox" };
  }
  bbox = clampEnforcementBbox(bbox);
  const key = bboxCacheKey(bbox);
  const hit = cache.get(key);
  if (hit && hit.exp > now) {
    return { cameras: hit.cameras, cached: true };
  }
  const pending = inflight.get(key);
  if (pending) {
    return { cameras: await pending, cached: false };
  }

  const run = (async () => {
    try {
      const payload = (await fetchOverpass(overpassQueryForBbox(bbox))) as {
        elements?: Array<{
          type?: string;
          id?: number;
          lat?: number;
          lon?: number;
          center?: { lat?: number; lon?: number };
          tags?: Record<string, string>;
        }>;
      };
      const cameras = camerasFromOverpassElements(payload.elements || []);
      cache.set(key, { cameras, exp: Date.now() + ENFORCEMENT_CACHE_MS });
      return cameras;
    } catch (error) {
      const stale = cache.get(key);
      if (stale) return stale.cameras;
      cache.set(key, { cameras: [], exp: Date.now() + ENFORCEMENT_FAIL_TTL_MS });
      throw error;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, run);
  try {
    return { cameras: await run, cached: false };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "overpass_error";
    return { cameras: [], cached: false, error: detail };
  }
}
