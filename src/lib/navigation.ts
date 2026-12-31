/** Normalized driving routes. Shared by the routing proxy and the map UI. */

import { flattenMapboxMaxspeedMph } from "@/lib/speedLimit";
import {
  laneVoicePhrase,
  readLaneList,
  type NavLane,
} from "@/lib/laneGuidance";

export type { NavLane };

export const NAV_USER_AGENT =
  "TrooperPing/1.0 (driving navigation; +https://trooperping.com; support@trooperping.com)";

export const OSRM_ROUTE_BASE = "https://router.project-osrm.org/route/v1/driving";

export const MAPBOX_DIRECTIONS_BASE =
  "https://api.mapbox.com/directions/v5/mapbox/driving-traffic";

export type CongestionLevel =
  | "low"
  | "moderate"
  | "heavy"
  | "severe"
  | "unknown";

export type NavProvider = "mapbox" | "osrm";

export interface NavStep {
  instruction: string;
  maneuverType: string;
  maneuverModifier: string | null;
  streetName: string;
  distanceMeters: number;
  durationSeconds: number;
  /** GeoJSON order: [lng, lat] */
  location: [number, number];
  /** Lanes at this maneuver, left to right, when the provider reports them. */
  lanes?: NavLane[];
  /** Spoken cue such as "use the right two lanes". */
  laneVoice?: string;
}

export interface CongestionSegment {
  congestion: CongestionLevel;
  coordinates: [number, number][];
}

export interface NavRoute {
  id: string;
  summary: string;
  distanceMeters: number;
  durationSeconds: number;
  /** Typical (non-live) duration when the provider reports it. */
  durationTypicalSeconds?: number;
  /** Live delay versus typical duration, in seconds. */
  trafficDelaySeconds?: number;
  trafficAware?: boolean;
  congestionSegments?: CongestionSegment[];
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
  steps: NavStep[];
  /**
   * Posted limit in mph for each geometry edge (coordinates.length - 1).
   * `null` means unknown or unlimited — never guessed.
   */
  speedLimitMph?: Array<number | null>;
}

export interface NavRoutePayload {
  routes: NavRoute[];
  provider: NavProvider;
  trafficAware: boolean;
}

interface OsrmManeuver {
  type?: string;
  modifier?: string;
  location?: number[];
  exit?: number;
  bearing_after?: number;
}

interface OsrmLane {
  valid?: boolean;
  active?: boolean;
  indications?: unknown;
  directions?: unknown;
  valid_indication?: string;
  active_direction?: string;
}

interface OsrmIntersection {
  lanes?: OsrmLane[];
}

interface MapboxBannerComponent {
  type?: string;
  directions?: unknown;
  active?: boolean;
  active_direction?: string;
}

interface MapboxBanner {
  distanceAlongGeometry?: number;
  primary?: { components?: MapboxBannerComponent[] };
  secondary?: { components?: MapboxBannerComponent[] };
  sub?: { components?: MapboxBannerComponent[] };
}

interface OsrmStep {
  distance?: number;
  duration?: number;
  name?: string;
  ref?: string;
  maneuver?: OsrmManeuver & { instruction?: string };
  intersections?: OsrmIntersection[];
  bannerInstructions?: MapboxBanner[];
  banner_instructions?: MapboxBanner[];
}

interface OsrmLeg {
  summary?: string;
  steps?: OsrmStep[];
  annotation?: {
    congestion?: unknown[];
    maxspeed?: unknown[];
  };
}

interface OsrmRoute {
  distance?: number;
  duration?: number;
  duration_typical?: number;
  geometry?: {
    type?: string;
    coordinates?: number[][];
  };
  legs?: OsrmLeg[];
}

export interface OsrmRouteResponse {
  code?: string;
  routes?: OsrmRoute[];
}

function finiteNonNeg(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return trimmed.slice(0, max - 1).trimEnd() + "…";
}

function streetLabel(step: OsrmStep): string {
  const name = (step.name || "").trim();
  const ref = (step.ref || "").trim();
  if (name && ref && !name.includes(ref)) return `${ref} ${name}`;
  return name || ref;
}

function modifierPhrase(modifier: string | undefined): string {
  switch (modifier) {
    case "uturn":
      return "U-turn";
    case "sharp right":
      return "sharp right";
    case "right":
      return "right";
    case "slight right":
      return "slight right";
    case "straight":
      return "straight";
    case "slight left":
      return "slight left";
    case "left":
      return "left";
    case "sharp left":
      return "sharp left";
    default:
      return "";
  }
}

function cardinal(bearing: number): string {
  const dirs = [
    "north",
    "northeast",
    "east",
    "southeast",
    "south",
    "southwest",
    "west",
    "northwest",
  ];
  const idx = Math.round((((bearing % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function onto(street: string): string {
  return street ? ` onto ${street}` : "";
}

export function instructionForStep(step: {
  maneuverType: string;
  maneuverModifier: string | null;
  streetName: string;
  exit?: number;
  bearingAfter?: number;
}): string {
  const type = step.maneuverType;
  const mod = step.maneuverModifier || "";
  const street = step.streetName;
  const phrase = modifierPhrase(mod);

  switch (type) {
    case "depart": {
      if (typeof step.bearingAfter === "number" && Number.isFinite(step.bearingAfter)) {
        return street
          ? `Head ${cardinal(step.bearingAfter)} on ${street}`
          : `Head ${cardinal(step.bearingAfter)}`;
      }
      return street ? `Start on ${street}` : "Start driving";
    }
    case "arrive":
      return street ? `Arrive at ${street}` : "Arrive at your destination";
    case "turn":
      if (mod === "uturn") return `Make a U-turn${onto(street)}`;
      return `Turn ${phrase || "ahead"}${onto(street)}`;
    case "new name":
    case "continue":
    case "notification":
      if (mod && mod !== "straight") return `Continue ${phrase}${onto(street)}`;
      return street ? `Continue on ${street}` : "Continue straight";
    case "merge":
      return `Merge${phrase ? ` ${phrase}` : ""}${onto(street)}`;
    case "on ramp":
      return `Take the ramp${phrase ? ` ${phrase}` : ""}${onto(street)}`;
    case "off ramp":
      return `Take the exit${phrase ? ` ${phrase}` : ""}${onto(street)}`;
    case "fork":
      return `Keep ${phrase || "ahead"}${onto(street)}`;
    case "end of road":
      if (mod === "uturn") return `At the end of the road, make a U-turn${onto(street)}`;
      return `At the end of the road, turn ${phrase || "ahead"}${onto(street)}`;
    case "roundabout":
    case "rotary": {
      const exit =
        typeof step.exit === "number" && step.exit > 0
          ? ` and take exit ${step.exit}`
          : "";
      return `Enter the roundabout${exit}${onto(street)}`;
    }
    case "exit roundabout":
    case "exit rotary":
      return `Exit the roundabout${onto(street)}`;
    case "roundabout turn":
      if (mod === "uturn") return `At the roundabout, make a U-turn${onto(street)}`;
      return `At the roundabout, turn ${phrase || "ahead"}${onto(street)}`;
    case "use lane":
      return street ? `Use the lane for ${street}` : "Use the correct lane";
    default:
      if (mod === "uturn") return `Make a U-turn${onto(street)}`;
      if (phrase && mod !== "straight") return `Continue ${phrase}${onto(street)}`;
      return street ? `Continue on ${street}` : "Continue straight";
  }
}

function readLocation(raw: number[] | undefined): [number, number] | null {
  if (!raw || raw.length < 2) return null;
  const lng = Number(raw[0]);
  const lat = Number(raw[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lng, lat];
}

function lanesFromBanner(step: OsrmStep | undefined): NavLane[] | undefined {
  if (!step) return undefined;
  const banners = step.bannerInstructions || step.banner_instructions || [];
  for (const banner of banners) {
    const groups = [
      banner.sub?.components,
      banner.primary?.components,
      banner.secondary?.components,
    ];
    for (const components of groups) {
      if (!components) continue;
      const lanes = components.filter((component) => component.type === "lane");
      const parsed = readLaneList(lanes);
      if (parsed && parsed.length >= 2) return parsed;
    }
  }
  return undefined;
}

function lanesFromIntersections(step: OsrmStep | undefined): NavLane[] | undefined {
  if (!step?.intersections) return undefined;
  for (const intersection of step.intersections) {
    const parsed = readLaneList(intersection.lanes);
    if (parsed && parsed.length >= 2) return parsed;
  }
  for (let i = step.intersections.length - 1; i >= 0; i--) {
    const parsed = readLaneList(step.intersections[i]?.lanes);
    if (parsed && parsed.length >= 2) return parsed;
  }
  return undefined;
}

function attachLaneGuidance(rawSteps: OsrmStep[], steps: NavStep[]): void {
  for (let i = 0; i < steps.length; i++) {
    const prev = i > 0 ? rawSteps[i - 1] : undefined;
    const current = rawSteps[i];
    const lanes =
      lanesFromBanner(prev) ||
      lanesFromIntersections(current) ||
      lanesFromIntersections(prev);
    if (!lanes) continue;
    steps[i].lanes = lanes;
    const phrase = laneVoicePhrase(lanes);
    if (phrase) steps[i].laneVoice = phrase;
  }
}

function normalizeSteps(legs: OsrmLeg[] | undefined): NavStep[] {
  const steps: NavStep[] = [];
  const rawSteps: OsrmStep[] = [];
  for (const leg of legs || []) {
    for (const step of leg.steps || []) {
      const location = readLocation(step.maneuver?.location);
      if (!location) continue;
      const maneuverType = (step.maneuver?.type || "continue").trim() || "continue";
      const rawMod = (step.maneuver?.modifier || "").trim();
      const maneuverModifier = rawMod ? rawMod : null;
      const streetName = clip(streetLabel(step), 80);
      const providerInstruction = (step.maneuver?.instruction || "").trim();
      const instruction = clip(
        providerInstruction ||
          instructionForStep({
            maneuverType,
            maneuverModifier,
            streetName,
            exit: step.maneuver?.exit,
            bearingAfter: step.maneuver?.bearing_after,
          }),
        180
      );
      rawSteps.push(step);
      steps.push({
        instruction,
        maneuverType,
        maneuverModifier,
        streetName,
        distanceMeters: Math.round(finiteNonNeg(step.distance)),
        durationSeconds: Math.round(finiteNonNeg(step.duration)),
        location,
      });
    }
  }
  attachLaneGuidance(rawSteps, steps);
  return steps;
}

function readLine(raw: number[][] | undefined): [number, number][] {
  const coordinates: [number, number][] = [];
  for (const pair of raw || []) {
    const point = readLocation(pair);
    if (!point) continue;
    const prev = coordinates[coordinates.length - 1];
    if (prev && prev[0] === point[0] && prev[1] === point[1]) continue;
    coordinates.push(point);
  }
  return coordinates;
}

function routeSummary(route: OsrmRoute, steps: NavStep[]): string {
  const summaries = (route.legs || [])
    .map((leg) => (leg.summary || "").trim())
    .filter(Boolean);
  if (summaries.length) return clip(summaries.join(" · "), 120);

  let best = "";
  let bestDistance = -1;
  for (const step of steps) {
    if (!step.streetName) continue;
    if (step.distanceMeters > bestDistance) {
      bestDistance = step.distanceMeters;
      best = step.streetName;
    }
  }
  return best || "Driving route";
}

/** Turn an OSRM payload into the public route list. Drops unusable routes. */
export function normalizeOsrmRoutes(payload: OsrmRouteResponse): NavRoute[] {
  const routes: NavRoute[] = [];
  const raw = payload.routes || [];
  for (let i = 0; i < raw.length && routes.length < 3; i++) {
    const route = raw[i];
    const coordinates = readLine(route.geometry?.coordinates);
    if (coordinates.length < 2) continue;
    const steps = normalizeSteps(route.legs);
    if (steps.length === 0) {
      const end = coordinates[coordinates.length - 1];
      steps.push({
        instruction: "Arrive at your destination",
        maneuverType: "arrive",
        maneuverModifier: null,
        streetName: "",
        distanceMeters: Math.round(finiteNonNeg(route.distance)),
        durationSeconds: Math.round(finiteNonNeg(route.duration)),
        location: end,
      });
    }
    routes.push({
      id: String(routes.length),
      summary: routeSummary(route, steps),
      distanceMeters: Math.round(finiteNonNeg(route.distance)),
      durationSeconds: Math.round(finiteNonNeg(route.duration)),
      trafficAware: false,
      geometry: { type: "LineString", coordinates },
      steps,
    });
  }
  return routes;
}

const CONGESTION_LEVELS = new Set<CongestionLevel>([
  "low",
  "moderate",
  "heavy",
  "severe",
  "unknown",
]);

function readCongestion(value: unknown): CongestionLevel {
  if (typeof value !== "string") return "unknown";
  const level = value.trim().toLowerCase() as CongestionLevel;
  return CONGESTION_LEVELS.has(level) ? level : "unknown";
}

function flattenCongestion(route: OsrmRoute): CongestionLevel[] {
  const levels: CongestionLevel[] = [];
  for (const leg of route.legs || []) {
    for (const entry of leg.annotation?.congestion || []) {
      levels.push(readCongestion(entry));
    }
  }
  return levels;
}

/**
 * Map per-edge congestion onto consecutive geometry vertices.
 * Mapbox returns one congestion value per coordinate pair.
 */
export function congestionSegmentsForRoute(
  coordinates: [number, number][],
  levels: CongestionLevel[]
): CongestionSegment[] {
  if (coordinates.length < 2 || levels.length === 0) return [];
  const edgeCount = Math.min(levels.length, coordinates.length - 1);
  const segments: CongestionSegment[] = [];
  let start = 0;
  let current = levels[0];
  for (let i = 1; i < edgeCount; i++) {
    if (levels[i] === current) continue;
    segments.push({
      congestion: current,
      coordinates: coordinates.slice(start, i + 1),
    });
    start = i;
    current = levels[i];
  }
  segments.push({
    congestion: current,
    coordinates: coordinates.slice(start, edgeCount + 1),
  });
  return segments.filter((segment) => segment.coordinates.length >= 2);
}

function typicalDuration(route: OsrmRoute): number | undefined {
  const typical = finiteNonNeg(route.duration_typical);
  if (typical > 0) return Math.round(typical);
  return undefined;
}

/** Turn a Mapbox driving-traffic payload into the public route list. */
export function normalizeMapboxRoutes(payload: OsrmRouteResponse): NavRoute[] {
  const routes: NavRoute[] = [];
  const raw = payload.routes || [];
  for (let i = 0; i < raw.length && routes.length < 3; i++) {
    const route = raw[i];
    const coordinates = readLine(route.geometry?.coordinates);
    if (coordinates.length < 2) continue;
    const steps = normalizeSteps(route.legs);
    if (steps.length === 0) {
      const end = coordinates[coordinates.length - 1];
      steps.push({
        instruction: "Arrive at your destination",
        maneuverType: "arrive",
        maneuverModifier: null,
        streetName: "",
        distanceMeters: Math.round(finiteNonNeg(route.distance)),
        durationSeconds: Math.round(finiteNonNeg(route.duration)),
        location: end,
      });
    }
    const durationSeconds = Math.round(finiteNonNeg(route.duration));
    const durationTypicalSeconds = typicalDuration(route);
    const trafficDelaySeconds =
      durationTypicalSeconds != null
        ? Math.max(0, durationSeconds - durationTypicalSeconds)
        : 0;
    const congestionSegments = congestionSegmentsForRoute(
      coordinates,
      flattenCongestion(route)
    );
    const speedLimitMph = flattenMapboxMaxspeedMph(route.legs);
    routes.push({
      id: String(routes.length),
      summary: routeSummary(route, steps),
      distanceMeters: Math.round(finiteNonNeg(route.distance)),
      durationSeconds,
      durationTypicalSeconds,
      trafficDelaySeconds,
      trafficAware: true,
      congestionSegments,
      geometry: { type: "LineString", coordinates },
      steps,
      speedLimitMph: speedLimitMph.length > 0 ? speedLimitMph : undefined,
    });
  }
  return routes;
}

export function mapboxDirectionsPath(
  fromLng: number,
  fromLat: number,
  toLng: number,
  toLat: number
): string {
  return (
    `/directions/v5/mapbox/driving-traffic/${fromLng},${fromLat};${toLng},${toLat}` +
    "?geometries=geojson&steps=true&overview=full&alternatives=true" +
    "&annotations=congestion,duration,distance,maxspeed&banner_instructions=true&voice_instructions=true"
  );
}
