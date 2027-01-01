/** When a road-alert popup is allowed to appear while driving. */

import { bearingDegrees } from "@/lib/geo";
import { metersBetween } from "@/lib/gpsSpeed";
import { lineStarts, projectToPolyline } from "@/lib/navGeometry";
import { isRoadAlertExpired } from "@/lib/roadAlertExpiry";

export const ROAD_ALERT_POPUP_CORRIDOR_M = 300;
export const ROAD_ALERT_POPUP_AHEAD_M = 1000;
export const ROAD_ALERT_DRIVE_MPH = 5;

export interface RoadAlertPopupInput {
  phase: "idle" | "preview" | "navigating" | "arrived";
  speedMph: number | null;
  stopped: boolean;
  driver: { lat: number; lng: number } | null;
  headingDeg: number | null;
  route: [number, number][] | null;
  alert: {
    lat: number;
    lng: number;
    endsAt?: string | null;
    detail?: string | null;
    title?: string | null;
  };
}

function headingDelta(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 360) % 360);
  return diff > 180 ? 360 - diff : diff;
}

function isAhead(opts: {
  driver: { lat: number; lng: number };
  headingDeg: number | null;
  route: [number, number][] | null;
  alert: { lat: number; lng: number };
}): boolean {
  if (opts.headingDeg != null && Number.isFinite(opts.headingDeg)) {
    const bearing = bearingDegrees(
      opts.driver.lat,
      opts.driver.lng,
      opts.alert.lat,
      opts.alert.lng
    );
    return headingDelta(bearing, opts.headingDeg) <= 90;
  }
  if (opts.route && opts.route.length >= 2) {
    const starts = lineStarts(opts.route).starts;
    const driverHit = projectToPolyline(
      opts.driver.lat,
      opts.driver.lng,
      opts.route,
      starts
    );
    const alertHit = projectToPolyline(
      opts.alert.lat,
      opts.alert.lng,
      opts.route,
      starts
    );
    return alertHit.alongMeters > driverHit.alongMeters + 25;
  }
  return false;
}

export function shouldPopRoadAlert(input: RoadAlertPopupInput): boolean {
  if (input.phase !== "navigating") return false;
  if (input.stopped) return false;
  if (input.speedMph == null || input.speedMph < ROAD_ALERT_DRIVE_MPH) return false;
  if (!input.driver) return false;
  if (!input.route || input.route.length < 2) return false;
  if (isRoadAlertExpired(input.alert)) return false;

  const starts = lineStarts(input.route).starts;
  const routeHit = projectToPolyline(
    input.alert.lat,
    input.alert.lng,
    input.route,
    starts
  );
  if (routeHit.distanceMeters <= ROAD_ALERT_POPUP_CORRIDOR_M) return true;

  const aheadMeters = metersBetween(
    input.driver.lat,
    input.driver.lng,
    input.alert.lat,
    input.alert.lng
  );
  if (aheadMeters > ROAD_ALERT_POPUP_AHEAD_M) return false;
  return isAhead({
    driver: input.driver,
    headingDeg: input.headingDeg,
    route: input.route,
    alert: input.alert,
  });
}
