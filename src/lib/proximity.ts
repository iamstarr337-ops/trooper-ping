import { bearingDegrees, distanceKm, headingDifference } from "./geo";
import type { Ping, PingType } from "./types";

/** 1 mile in kilometers. */
export const MI_TO_KM = 1.609344;

/** Approach alert radius. */
export const APPROACH_MILES = 1.5;
export const APPROACH_KM = APPROACH_MILES * MI_TO_KM;

/** Close alert radius (~2,100 ft). */
export const CLOSE_MILES = 0.4;
export const CLOSE_KM = CLOSE_MILES * MI_TO_KM;

/** Keep a shown pin until it drifts a little past the approach ring. */
export const APPROACH_EXIT_KM = 1.65 * MI_TO_KM;

/** Pins within this half-angle of travel heading count as ahead. */
export const AHEAD_HALF_ANGLE_DEG = 70;

/** Below this, the banner and callout switch from miles to feet. */
export const FEET_UNDER_MILES = 0.2;

export type AlertStage = "approach" | "close";

export interface ProximityHit {
  ping: Ping;
  distanceKm: number;
  bearingDeg: number;
  ahead: boolean;
}

export interface AnnouncedStages {
  approach: boolean;
  close: boolean;
}

export interface ProximityMemory {
  announced: Map<string, AnnouncedStages>;
  dismissed: Set<string>;
}

export interface ProximityDecision {
  hit: ProximityHit | null;
  stage: AlertStage | null;
  /** Stage to chime and speak once. Null when this stage was already announced. */
  announce: AlertStage | null;
}

export function createProximityMemory(): ProximityMemory {
  return {
    announced: new Map(),
    dismissed: new Set(),
  };
}

export function milesFromKm(km: number): number {
  return km / MI_TO_KM;
}

export function formatAlertDistance(km: number): string {
  const miles = milesFromKm(km);
  if (miles < FEET_UNDER_MILES) {
    const feet = Math.max(10, Math.round((miles * 5280) / 10) * 10);
    return `${feet} ft`;
  }
  const rounded = Math.round(miles * 10) / 10;
  return `${rounded.toFixed(1)} mi`;
}

export function spokenDistance(km: number): string {
  const miles = milesFromKm(km);
  if (miles < FEET_UNDER_MILES) {
    const feet = Math.max(10, Math.round((miles * 5280) / 10) * 10);
    return `${feet} ${feet === 1 ? "foot" : "feet"}`;
  }
  const rounded = Math.round(miles * 10) / 10;
  if (Math.abs(rounded - 1) < 0.001) return "1 mile";
  return `${rounded.toFixed(1)} miles`;
}

export function calloutText(type: PingType, distanceKmValue: number): string {
  const kind = type === "speed_check" ? "Speed check" : "Trooper";
  return `${kind} ahead in ${spokenDistance(distanceKmValue)}`;
}

export function isAheadOfTravel(
  headingDeg: number,
  bearingDeg: number,
  halfAngle = AHEAD_HALF_ANGLE_DEG
): boolean {
  return headingDifference(headingDeg, bearingDeg) <= halfAngle;
}

/**
 * Closest active pin inside the approach ring.
 * When heading is known and at least one pin is ahead, only ahead pins compete.
 */
export function selectAlertPin(
  origin: { lat: number; lng: number },
  headingDeg: number | null,
  pings: Ping[],
  dismissed: ReadonlySet<string>,
  stickyId?: string | null
): ProximityHit | null {
  const hits: ProximityHit[] = [];

  for (const ping of pings) {
    if (dismissed.has(ping.id)) continue;
    const dist = distanceKm(origin.lat, origin.lng, ping.lat, ping.lng);
    const sticky = stickyId != null && ping.id === stickyId;
    const limit = sticky ? APPROACH_EXIT_KM : APPROACH_KM;
    if (dist > limit) continue;
    const bearingDeg = bearingDegrees(origin.lat, origin.lng, ping.lat, ping.lng);
    hits.push({
      ping,
      distanceKm: dist,
      bearingDeg,
      ahead:
        headingDeg != null && Number.isFinite(headingDeg)
          ? isAheadOfTravel(headingDeg, bearingDeg)
          : false,
    });
  }

  if (hits.length === 0) return null;

  const headingKnown = headingDeg != null && Number.isFinite(headingDeg);
  const pool =
    headingKnown && hits.some((hit) => hit.ahead)
      ? hits.filter((hit) => hit.ahead)
      : hits;

  pool.sort((a, b) => a.distanceKm - b.distanceKm);
  return pool[0] ?? null;
}

function stageForDistance(distanceKmValue: number): AlertStage {
  return distanceKmValue <= CLOSE_KM ? "close" : "approach";
}

/**
 * Pick the pin to show and whether this stage should speak.
 * Memory is updated so the same pin never announces the same stage twice.
 */
export function evaluateProximity(
  origin: { lat: number; lng: number },
  headingDeg: number | null,
  pings: Ping[],
  memory: ProximityMemory,
  stickyId?: string | null
): ProximityDecision {
  const hit = selectAlertPin(
    origin,
    headingDeg,
    pings,
    memory.dismissed,
    stickyId
  );
  if (!hit) return { hit: null, stage: null, announce: null };

  const stage = stageForDistance(hit.distanceKm);
  const prev = memory.announced.get(hit.ping.id) ?? {
    approach: false,
    close: false,
  };

  let announce: AlertStage | null = null;
  if (stage === "close") {
    if (!prev.close) {
      announce = "close";
      prev.close = true;
      prev.approach = true;
    }
  } else if (!prev.approach && hit.distanceKm <= APPROACH_KM) {
    announce = "approach";
    prev.approach = true;
  }

  memory.announced.set(hit.ping.id, prev);
  return { hit, stage, announce };
}
