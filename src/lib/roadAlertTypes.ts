/** Shared road-alert types for the driving banner and API. */

export type RoadAlertKind =
  | "crash"
  | "closure"
  | "construction"
  | "police"
  | "weather"
  | "incident";

export type RoadAlertSeverity = "info" | "severe";

export interface RoadAlert {
  id: string;
  kind: RoadAlertKind;
  severity: RoadAlertSeverity;
  title: string;
  detail: string;
  road: string | null;
  lat: number;
  lng: number;
  source: string;
  sourceUrl: string | null;
  distanceKm: number;
  alongRoute: boolean;
  /** Provider end time, ISO or epoch, when the feed reports one. */
  endsAt?: string | null;
}

export interface RoadAlertProviderStatus {
  id: string;
  label: string;
  states: string[];
  needsKey: boolean;
  envVar: string | null;
  skipped: boolean;
  ok: boolean;
  count: number;
  error: string | null;
}

export interface RoadAlertsResponse {
  alerts: RoadAlert[];
  providers: RoadAlertProviderStatus[];
  cached: boolean;
  corridorKm: number;
}

export const ROAD_ALERT_NEARBY_KM = 12;
export const ROAD_ALERT_CORRIDOR_METERS = 900;
export const ROAD_ALERT_CACHE_MS = 5 * 60 * 1000;
