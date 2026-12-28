import { bearingDegrees } from "@/lib/geo";
import { metersBetween } from "@/lib/gpsSpeed";
import type { Ping } from "@/lib/types";
import type { NavRoute, NavStep } from "@/lib/navigation";

export const OFF_ROUTE_METERS = 80;
export const ARRIVE_METERS = 40;
export const ADVANCE_METERS = 28;
export const ROUTE_CORRIDOR_METERS = 400;

export interface PreparedRoute extends NavRoute {
  lengthMeters: number;
  /** Cumulative meters at each geometry vertex. */
  starts: number[];
  /** Distance along the line for each step maneuver. */
  stepAlong: number[];
}

export interface PolylineHit {
  distanceMeters: number;
  alongMeters: number;
}

export interface NavProgress {
  stepIndex: number;
  step: NavStep | null;
  thenStep: NavStep | null;
  distanceToManeuverMeters: number;
  approachMeters: number;
  remainingMeters: number;
  remainingSeconds: number;
  etaMs: number;
  arrived: boolean;
  offRoute: boolean;
  segmentBearing: number | null;
}

function projectSegment(
  lat: number,
  lng: number,
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): { t: number; distance: number } {
  const mLat = 111320;
  const mLng = 111320 * Math.cos((lat * Math.PI) / 180);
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
  return { t, distance: Math.hypot(cx, cy) };
}

export function lineStarts(coordinates: [number, number][]): {
  lengthMeters: number;
  starts: number[];
} {
  const starts = [0];
  let length = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const a = coordinates[i - 1];
    const b = coordinates[i];
    length += metersBetween(a[1], a[0], b[1], b[0]);
    starts.push(length);
  }
  return { lengthMeters: length, starts };
}

export function projectToPolyline(
  lat: number,
  lng: number,
  coordinates: [number, number][],
  starts?: number[]
): PolylineHit {
  if (coordinates.length === 0) {
    return { distanceMeters: Infinity, alongMeters: 0 };
  }
  if (coordinates.length === 1) {
    return {
      distanceMeters: metersBetween(lat, lng, coordinates[0][1], coordinates[0][0]),
      alongMeters: 0,
    };
  }
  const alongStarts = starts ?? lineStarts(coordinates).starts;
  let bestDist = Infinity;
  let bestAlong = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const a = coordinates[i - 1];
    const b = coordinates[i];
    const proj = projectSegment(lat, lng, a[1], a[0], b[1], b[0]);
    if (proj.distance < bestDist) {
      bestDist = proj.distance;
      const segLen = alongStarts[i] - alongStarts[i - 1];
      bestAlong = alongStarts[i - 1] + proj.t * segLen;
    }
  }
  return { distanceMeters: bestDist, alongMeters: bestAlong };
}

export function prepareRoute(route: NavRoute): PreparedRoute {
  const coordinates = route.geometry.coordinates;
  const { lengthMeters, starts } = lineStarts(coordinates);
  let prev = 0;
  const stepAlong = route.steps.map((step) => {
    const hit = projectToPolyline(
      step.location[1],
      step.location[0],
      coordinates,
      starts
    );
    const along = Math.max(prev, hit.alongMeters);
    prev = along;
    return along;
  });
  return { ...route, lengthMeters, starts, stepAlong };
}

function segmentBearing(
  coordinates: [number, number][],
  starts: number[],
  along: number
): number | null {
  if (coordinates.length < 2) return null;
  let idx = 0;
  for (let i = 1; i < starts.length; i++) {
    if (starts[i] >= along) {
      idx = i - 1;
      break;
    }
    idx = i - 1;
  }
  const a = coordinates[idx];
  const b = coordinates[Math.min(coordinates.length - 1, idx + 1)];
  if (!a || !b || (a[0] === b[0] && a[1] === b[1])) return null;
  return bearingDegrees(a[1], a[0], b[1], b[0]);
}

function destinationOf(route: NavRoute): { lat: number; lng: number } | null {
  const lastStep = route.steps[route.steps.length - 1];
  if (lastStep) {
    return { lng: lastStep.location[0], lat: lastStep.location[1] };
  }
  const end = route.geometry.coordinates[route.geometry.coordinates.length - 1];
  if (!end) return null;
  return { lng: end[0], lat: end[1] };
}

export function evaluateNavProgress(
  pos: { lat: number; lng: number },
  route: PreparedRoute,
  nowMs: number,
  speedMps: number | null
): NavProgress {
  const hit = projectToPolyline(
    pos.lat,
    pos.lng,
    route.geometry.coordinates,
    route.starts
  );
  const along = hit.alongMeters;
  const dest = destinationOf(route);
  const destMeters = dest
    ? metersBetween(pos.lat, pos.lng, dest.lat, dest.lng)
    : Infinity;

  let stepIndex = Math.max(0, route.steps.length - 1);
  for (let i = 0; i < route.steps.length; i++) {
    if (route.stepAlong[i] > along + ADVANCE_METERS) {
      stepIndex = i;
      break;
    }
  }

  const step = route.steps[stepIndex] ?? null;
  const thenStep = route.steps[stepIndex + 1] ?? null;
  const prevAlong = stepIndex > 0 ? route.stepAlong[stepIndex - 1] : 0;
  const maneuverAlong = route.stepAlong[stepIndex] ?? route.lengthMeters;
  const distanceToManeuverMeters = Math.max(0, maneuverAlong - along);
  const approachMeters = Math.max(0, maneuverAlong - prevAlong);
  const remainingMeters = Math.max(0, route.lengthMeters - along);

  let remainingSeconds =
    route.lengthMeters > 0
      ? route.durationSeconds * (remainingMeters / route.lengthMeters)
      : 0;
  if (
    speedMps != null &&
    speedMps > 2 &&
    remainingMeters > 30 &&
    remainingMeters / speedMps < route.durationSeconds * 3 + 120
  ) {
    const live = remainingMeters / speedMps;
    remainingSeconds = live * 0.6 + remainingSeconds * 0.4;
  }

  const arrived =
    destMeters <= ARRIVE_METERS ||
    (step?.maneuverType === "arrive" && distanceToManeuverMeters <= ARRIVE_METERS);

  return {
    stepIndex,
    step,
    thenStep,
    distanceToManeuverMeters,
    approachMeters,
    remainingMeters,
    remainingSeconds: Math.max(0, remainingSeconds),
    etaMs: nowMs + Math.max(0, remainingSeconds) * 1000,
    arrived,
    offRoute: hit.distanceMeters > OFF_ROUTE_METERS,
    segmentBearing: segmentBearing(route.geometry.coordinates, route.starts, along),
  };
}

/** Pins whose coordinates fall inside the route corridor. Caller must already hold coordinates. */
export function pingsAlongRoute(
  pings: Ping[],
  coordinates: [number, number][],
  corridorMeters = ROUTE_CORRIDOR_METERS
): Ping[] {
  if (coordinates.length === 0 || pings.length === 0) return [];
  const starts = lineStarts(coordinates).starts;
  return pings.filter((ping) => {
    const hit = projectToPolyline(ping.lat, ping.lng, coordinates, starts);
    return hit.distanceMeters <= corridorMeters;
  });
}
