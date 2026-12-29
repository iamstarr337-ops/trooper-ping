/** Posted speed-limit parsing and route-segment lookup. Display is always mph. */

const KMH_TO_MPH = 0.621371192;
const MAX_POSTED_MPH = 120;

export const OVER_LIMIT_MPH = 5;
export const OVER_LIMIT_HOLD_MS = 3000;
export const IDLE_LOOKUP_MIN_MPH = 10;
export const IDLE_LOOKUP_MIN_INTERVAL_MS = 10_000;
export const SPEED_LIMIT_GRID_METERS = 50;

export function kmhToMph(kmh: number): number {
  return kmh * KMH_TO_MPH;
}

/** Round a converted limit to a whole mph value, or null when unusable. */
export function roundPostedMph(mph: number): number | null {
  if (!Number.isFinite(mph) || mph <= 0 || mph > MAX_POSTED_MPH) return null;
  return Math.round(mph);
}

function unitToMph(speed: number, unit: string): number | null {
  const normalized = unit.trim().toLowerCase();
  if (normalized === "mph" || normalized === "mp/h") return roundPostedMph(speed);
  if (
    normalized === "km/h" ||
    normalized === "kmh" ||
    normalized === "kph" ||
    normalized === "km/hr"
  ) {
    return roundPostedMph(kmhToMph(speed));
  }
  return null;
}

/**
 * Mapbox Directions `annotation.maxspeed` entry.
 * Known limits include `speed` + `unit` (`mph` or `km/h`).
 * `unknown` and `none` (unlimited) hide the sign.
 */
export function mphFromMapboxMaxspeed(value: unknown): number | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as {
    speed?: unknown;
    unit?: unknown;
    unknown?: unknown;
    none?: unknown;
  };
  if (entry.unknown === true || entry.none === true) return null;
  const speed = typeof entry.speed === "number" ? entry.speed : Number(entry.speed);
  if (!Number.isFinite(speed) || speed <= 0) return null;
  if (typeof entry.unit !== "string" || !entry.unit.trim()) return null;
  return unitToMph(speed, entry.unit);
}

/**
 * OSM `maxspeed` tag. Accepts `NN mph` and km/h forms.
 * Bare numbers follow OSM (km/h). Implicit country codes are ignored.
 */
export function mphFromOsmMaxspeed(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!text) return null;
  if (
    text === "none" ||
    text === "signals" ||
    text === "variable" ||
    text === "walk" ||
    text === "unknown" ||
    text.startsWith("us:")
  ) {
    return null;
  }

  const withUnit = text.match(
    /^(\d+(?:\.\d+)?)\s*(mph|mp\/h|km\/h|kmh|kph|km\/hr)\b/
  );
  if (withUnit) return unitToMph(Number(withUnit[1]), withUnit[2]);

  const bare = text.match(/^(\d+(?:\.\d+)?)$/);
  if (bare) return roundPostedMph(kmhToMph(Number(bare[1])));
  return null;
}

export function flattenMapboxMaxspeedMph(legs: Array<{
  annotation?: { maxspeed?: unknown[] };
}> | undefined): Array<number | null> {
  const limits: Array<number | null> = [];
  for (const leg of legs || []) {
    for (const entry of leg.annotation?.maxspeed || []) {
      limits.push(mphFromMapboxMaxspeed(entry));
    }
  }
  return limits;
}

/** Posted mph for the geometry edge at `alongMeters`, or null when unknown. */
export function speedLimitAtAlong(
  limits: Array<number | null> | undefined,
  starts: number[],
  alongMeters: number
): number | null {
  if (!limits || limits.length === 0 || starts.length < 2) return null;
  const edgeCount = Math.min(limits.length, starts.length - 1);
  if (edgeCount <= 0) return null;
  let idx = 0;
  for (let i = 1; i <= edgeCount; i++) {
    if (starts[i] >= alongMeters) {
      idx = i - 1;
      break;
    }
    idx = i - 1;
  }
  const value = limits[Math.max(0, Math.min(idx, edgeCount - 1))];
  return value == null ? null : value;
}

/** ~50 m cache / lookup cell. */
export function speedLimitGridKey(lat: number, lng: number): string {
  const dLat = SPEED_LIMIT_GRID_METERS / 111_320;
  const cos = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const dLng = SPEED_LIMIT_GRID_METERS / (111_320 * cos);
  const gLat = Math.round(lat / dLat) * dLat;
  const gLng = Math.round(lng / dLng) * dLng;
  return `${gLat.toFixed(5)},${gLng.toFixed(5)}`;
}

export function isOverPostedLimit(
  speedMph: number | null,
  limitMph: number | null
): boolean {
  if (speedMph == null || limitMph == null) return false;
  if (!Number.isFinite(speedMph) || !Number.isFinite(limitMph)) return false;
  return speedMph > limitMph + OVER_LIMIT_MPH;
}
