import { distanceKm } from "@/lib/geo";
import { metersBetween } from "@/lib/gpsSpeed";
import { lineStarts, projectToPolyline } from "@/lib/navGeometry";
import {
  ROAD_ALERT_CORRIDOR_METERS,
  ROAD_ALERT_NEARBY_KM,
  type RoadAlert,
  type RoadAlertKind,
  type RoadAlertSeverity,
} from "@/lib/roadAlertTypes";
import type { StateBounds } from "@/lib/usState";

export interface QueryArea {
  lat: number;
  lng: number;
  destLat: number | null;
  destLng: number | null;
  route: [number, number][];
}

export function clipText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const trimmed = value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!trimmed) return "";
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

export function classifyKind(text: string): RoadAlertKind {
  const value = text.toLowerCase();
  if (/\b(police|law enforcement|officer|thp|shp|asp)\b/.test(value)) {
    return "police";
  }
  if (/\b(crash|accident|collision|wreck|overturn)\b/.test(value)) {
    return "crash";
  }
  if (
    /\b(clos(ed|ure)|all lanes closed|road closed|bridge closed)\b/.test(value)
  ) {
    return "closure";
  }
  if (
    /\b(construct\w*|road work|roadwork|maintenance|resurfac\w*|work zone|lane closed)\b/.test(
      value
    )
  ) {
    return "construction";
  }
  if (
    /\b(weather|flood|ice|snow|storm|wind|fog|tornado|winter)\b/.test(value)
  ) {
    return "weather";
  }
  return "incident";
}

export function classifySeverity(
  kind: RoadAlertKind,
  text: string,
  flaggedSevere = false
): RoadAlertSeverity {
  if (flaggedSevere) return "severe";
  if (kind === "crash" || kind === "closure" || kind === "weather") {
    return "severe";
  }
  const value = text.toLowerCase();
  if (
    /\b(all lanes closed|road closed|fatal|injur|hazmat|wrong way)\b/.test(value)
  ) {
    return "severe";
  }
  return "info";
}

export function titleForKind(kind: RoadAlertKind): string {
  switch (kind) {
    case "crash":
      return "Crash ahead";
    case "closure":
      return "Road closed";
    case "construction":
      return "Construction";
    case "police":
      return "Police activity";
    case "weather":
      return "Severe weather";
    default:
      return "Road incident";
  }
}

export function queryBounds(area: QueryArea): StateBounds {
  const lats = [area.lat];
  const lngs = [area.lng];
  if (area.destLat != null && area.destLng != null) {
    lats.push(area.destLat);
    lngs.push(area.destLng);
  }
  for (const [lng, lat] of area.route) {
    lats.push(lat);
    lngs.push(lng);
  }
  return {
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats),
    minLng: Math.min(...lngs),
    maxLng: Math.max(...lngs),
  };
}

export function pointInBounds(
  lat: number,
  lng: number,
  bounds: StateBounds,
  padDeg = 0.4
): boolean {
  return (
    lat >= bounds.minLat - padDeg &&
    lat <= bounds.maxLat + padDeg &&
    lng >= bounds.minLng - padDeg &&
    lng <= bounds.maxLng + padDeg
  );
}

export function sampleRoute(
  coordinates: [number, number][],
  stepKm = 25,
  maxPoints = 8
): { lat: number; lng: number }[] {
  if (coordinates.length === 0) return [];
  const out: { lat: number; lng: number }[] = [];
  const first = coordinates[0];
  out.push({ lat: first[1], lng: first[0] });
  let since = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const a = coordinates[i - 1];
    const b = coordinates[i];
    since += distanceKm(a[1], a[0], b[1], b[0]);
    if (since >= stepKm) {
      out.push({ lat: b[1], lng: b[0] });
      since = 0;
      if (out.length >= maxPoints - 1) break;
    }
  }
  const last = coordinates[coordinates.length - 1];
  const lastPoint = { lat: last[1], lng: last[0] };
  const prev = out[out.length - 1];
  if (!prev || prev.lat !== lastPoint.lat || prev.lng !== lastPoint.lng) {
    out.push(lastPoint);
  }
  return out.slice(0, maxPoints);
}

export function parseRouteParam(raw: string | null): [number, number][] {
  if (!raw) return [];
  const out: [number, number][] = [];
  for (const part of raw.split(";")) {
    const [latRaw, lngRaw] = part.split(",");
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push([lng, lat]);
    if (out.length >= 80) break;
  }
  return out;
}

export function simplifyRoute(
  coordinates: [number, number][],
  maxPoints = 60
): [number, number][] {
  if (coordinates.length <= maxPoints) return coordinates;
  const step = (coordinates.length - 1) / (maxPoints - 1);
  const out: [number, number][] = [];
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round(i * step);
    const point = coordinates[Math.min(coordinates.length - 1, idx)];
    if (point) out.push(point);
  }
  return out;
}

export function encodeRouteParam(coordinates: [number, number][]): string {
  return simplifyRoute(coordinates)
    .map(([lng, lat]) => `${lat.toFixed(4)},${lng.toFixed(4)}`)
    .join(";");
}

function nearestDistanceKm(
  lat: number,
  lng: number,
  area: QueryArea
): { distanceKm: number; alongRoute: boolean } {
  const fromDriver = distanceKm(area.lat, area.lng, lat, lng);
  if (area.route.length >= 2) {
    const starts = lineStarts(area.route).starts;
    const hit = projectToPolyline(lat, lng, area.route, starts);
    const corridorKm = ROAD_ALERT_CORRIDOR_METERS / 1000;
    if (hit.distanceMeters <= ROAD_ALERT_CORRIDOR_METERS) {
      return {
        distanceKm: Math.min(fromDriver, hit.distanceMeters / 1000),
        alongRoute: true,
      };
    }
    if (fromDriver <= ROAD_ALERT_NEARBY_KM) {
      return { distanceKm: fromDriver, alongRoute: false };
    }
    if (
      area.destLat != null &&
      area.destLng != null &&
      distanceKm(area.destLat, area.destLng, lat, lng) <= ROAD_ALERT_NEARBY_KM
    ) {
      return {
        distanceKm: distanceKm(area.destLat, area.destLng, lat, lng),
        alongRoute: false,
      };
    }
    if (hit.distanceMeters / 1000 <= corridorKm * 2 && fromDriver <= 25) {
      return { distanceKm: fromDriver, alongRoute: true };
    }
    return { distanceKm: fromDriver, alongRoute: false };
  }

  if (fromDriver <= ROAD_ALERT_NEARBY_KM) {
    return { distanceKm: fromDriver, alongRoute: false };
  }
  if (
    area.destLat != null &&
    area.destLng != null &&
    distanceKm(area.destLat, area.destLng, lat, lng) <= ROAD_ALERT_NEARBY_KM
  ) {
    return {
      distanceKm: distanceKm(area.destLat, area.destLng, lat, lng),
      alongRoute: true,
    };
  }
  return { distanceKm: fromDriver, alongRoute: false };
}

export function filterAlertsToArea(
  alerts: Omit<RoadAlert, "distanceKm" | "alongRoute">[],
  area: QueryArea
): RoadAlert[] {
  const out: RoadAlert[] = [];
  for (const alert of alerts) {
    const hit = nearestDistanceKm(alert.lat, alert.lng, area);
    const nearDriver = hit.distanceKm <= ROAD_ALERT_NEARBY_KM;
    if (!nearDriver && !hit.alongRoute) continue;
    if (
      area.route.length < 2 &&
      area.destLat == null &&
      hit.distanceKm > ROAD_ALERT_NEARBY_KM
    ) {
      continue;
    }
    out.push({
      ...alert,
      distanceKm: Math.round(hit.distanceKm * 10) / 10,
      alongRoute: hit.alongRoute,
    });
  }
  out.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "severe" ? -1 : 1;
    if (a.alongRoute !== b.alongRoute) return a.alongRoute ? -1 : 1;
    return a.distanceKm - b.distanceKm;
  });
  return out.slice(0, 40);
}

export function centroidOfGeometry(geometry: {
  type?: string;
  coordinates?: unknown;
} | null): { lat: number; lng: number } | null {
  if (!geometry || geometry.coordinates == null) return null;
  const points: [number, number][] = [];
  const walk = (value: unknown) => {
    if (!Array.isArray(value) || value.length === 0) return;
    if (typeof value[0] === "number" && typeof value[1] === "number") {
      points.push([value[0], value[1]]);
      return;
    }
    for (const child of value) walk(child);
  };
  walk(geometry.coordinates);
  if (points.length === 0) return null;
  const mid = points[Math.floor(points.length / 2)] || points[0];
  const lng = mid[0];
  const lat = mid[1];
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

export function metersToKmLabel(meters: number): string {
  if (meters < 1000) return `${Math.max(50, Math.round(meters / 50) * 50)} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
}

export function alertDistanceLabel(distanceKmValue: number): string {
  return metersToKmLabel(distanceKmValue * 1000);
}

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  return metersBetween(lat1, lng1, lat2, lng2);
}
