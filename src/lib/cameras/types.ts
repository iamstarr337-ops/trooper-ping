export const SUPPORTED_CAMERA_STATES = [
  "TN",
  "MS",
  "AK",
  "AL",
  "AZ",
  "CA",
  "CT",
  "DE",
  "FL",
  "GA",
  "HI",
  "IA",
  "ID",
  "IL",
  "IN",
  "KS",
  "LA",
  "MD",
  "ME",
  "MI",
  "MO",
  "NC",
  "ND",
  "NE",
  "NH",
  "NM",
  "NV",
  "OR",
  "PA",
  "TX",
  "UT",
  "VT",
  "WA",
  "WI",
] as const;

export type CameraState = (typeof SUPPORTED_CAMERA_STATES)[number];

export const CAMERA_STATE_COUNT = SUPPORTED_CAMERA_STATES.length;

export interface Camera {
  id: string;
  state: CameraState;
  name: string;
  lat: number;
  lng: number;
  snapshotUrl?: string | null;
  videoUrl?: string | null;
  credit: string;
  sourceUrl?: string;
}

export interface CamerasResponse {
  cameras: Camera[];
  credits: string[];
  disclaimer: string;
  counts: Partial<Record<CameraState, number>>;
  supportedStates: CameraState[];
  statesFetched: CameraState[];
}

export interface StateBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export const CAMERA_DISCLAIMER =
  "As-is DOT feed; not affiliated with MDOT, TDOT, or any state agency.";

export const CREDIT_MS = "Mississippi DOT (MDOT Traffic)";
export const CREDIT_TN = "Tennessee DOT (TDOT SmartWay)";

export const STATE_CREDITS: Record<CameraState, string> = {
  TN: CREDIT_TN,
  MS: CREDIT_MS,
  AK: "Alaska DOT&PF (511 Alaska)",
  AL: "Alabama DOT (ALGO Traffic)",
  AZ: "Arizona DOT (AZ511)",
  CA: "California DOT (Caltrans CWWP2)",
  CT: "Connecticut DOT (CTroads)",
  DE: "Delaware DOT (DelDOT)",
  FL: "Florida DOT (FL511)",
  GA: "Georgia DOT (511GA)",
  HI: "Hawaii DOT (GoAkamai)",
  IA: "Iowa DOT (511ia.org)",
  ID: "Idaho Transportation Dept (511 Idaho)",
  IL: "Illinois DOT (Getting Around Illinois)",
  IN: "Indiana DOT (511in.org)",
  KS: "Kansas DOT (KanDrive)",
  LA: "Louisiana DOTD (511LA)",
  MD: "Maryland DOT SHA (CHART)",
  ME: "MaineDOT (New England 511)",
  MI: "Michigan DOT (Mi Drive)",
  MO: "Missouri DOT (MoDOT Traveler Information)",
  NC: "North Carolina DOT (DriveNC / TIMS)",
  ND: "North Dakota DOT (ND Roads)",
  NE: "Nebraska DOT (511 Nebraska)",
  NH: "NHDOT (New England 511)",
  NM: "New Mexico DOT (NMRoads)",
  NV: "Nevada DOT (NV Roads)",
  OR: "Oregon DOT (TripCheck)",
  PA: "Pennsylvania DOT (511PA)",
  TX: "Texas DOT (TxDOT ITS)",
  UT: "Utah DOT (UDOT Traffic)",
  VT: "VTrans (New England 511)",
  WA: "Washington State DOT (WSDOT)",
  WI: "Wisconsin DOT (511WI)",
};

/** Approximate WGS84 bounding boxes for supported camera states. */
export const STATE_BOUNDS: Record<CameraState, StateBounds> = {
  AK: { minLat: 51.2, maxLat: 71.5, minLng: -179.2, maxLng: -129.9 },
  AL: { minLat: 30.14, maxLat: 35.01, minLng: -88.48, maxLng: -84.89 },
  AZ: { minLat: 31.33, maxLat: 37.01, minLng: -114.82, maxLng: -109.04 },
  CA: { minLat: 32.53, maxLat: 42.01, minLng: -124.42, maxLng: -114.13 },
  CT: { minLat: 40.98, maxLat: 42.05, minLng: -73.73, maxLng: -71.78 },
  DE: { minLat: 38.45, maxLat: 39.84, minLng: -75.79, maxLng: -75.05 },
  FL: { minLat: 24.52, maxLat: 31.0, minLng: -87.63, maxLng: -80.03 },
  GA: { minLat: 30.36, maxLat: 35.0, minLng: -85.61, maxLng: -80.84 },
  HI: { minLat: 18.91, maxLat: 22.24, minLng: -160.25, maxLng: -154.8 },
  IA: { minLat: 40.37, maxLat: 43.51, minLng: -96.64, maxLng: -90.14 },
  ID: { minLat: 41.99, maxLat: 49.0, minLng: -117.24, maxLng: -111.04 },
  IL: { minLat: 36.97, maxLat: 42.51, minLng: -91.51, maxLng: -87.02 },
  IN: { minLat: 37.77, maxLat: 41.76, minLng: -88.1, maxLng: -84.78 },
  KS: { minLat: 36.99, maxLat: 40.0, minLng: -102.05, maxLng: -94.59 },
  LA: { minLat: 28.93, maxLat: 33.02, minLng: -94.04, maxLng: -88.82 },
  MD: { minLat: 37.91, maxLat: 39.72, minLng: -79.49, maxLng: -75.05 },
  ME: { minLat: 43.06, maxLat: 47.46, minLng: -71.08, maxLng: -66.95 },
  MI: { minLat: 41.7, maxLat: 48.31, minLng: -90.42, maxLng: -82.41 },
  MO: { minLat: 35.99, maxLat: 40.61, minLng: -95.77, maxLng: -89.1 },
  MS: { minLat: 30.17, maxLat: 35.0, minLng: -91.66, maxLng: -88.1 },
  NC: { minLat: 33.84, maxLat: 36.59, minLng: -84.32, maxLng: -75.46 },
  ND: { minLat: 45.93, maxLat: 49.0, minLng: -104.05, maxLng: -96.55 },
  NE: { minLat: 39.99, maxLat: 43.0, minLng: -104.05, maxLng: -95.31 },
  NH: { minLat: 42.7, maxLat: 45.31, minLng: -72.56, maxLng: -70.61 },
  NM: { minLat: 31.33, maxLat: 37.0, minLng: -109.05, maxLng: -103.0 },
  NV: { minLat: 35.0, maxLat: 42.0, minLng: -120.01, maxLng: -114.04 },
  OR: { minLat: 41.99, maxLat: 46.29, minLng: -124.57, maxLng: -116.46 },
  PA: { minLat: 39.72, maxLat: 42.27, minLng: -80.52, maxLng: -74.69 },
  TN: { minLat: 34.98, maxLat: 36.68, minLng: -90.31, maxLng: -81.65 },
  TX: { minLat: 25.84, maxLat: 36.5, minLng: -106.65, maxLng: -93.51 },
  UT: { minLat: 36.99, maxLat: 42.0, minLng: -114.05, maxLng: -109.04 },
  VT: { minLat: 42.73, maxLat: 45.02, minLng: -73.44, maxLng: -71.46 },
  WA: { minLat: 45.54, maxLat: 49.0, minLng: -124.85, maxLng: -116.92 },
  WI: { minLat: 42.49, maxLat: 47.08, minLng: -92.89, maxLng: -86.25 },
};

export const MID_SOUTH_OVERVIEW = {
  lat: 33.5,
  lng: -89.5,
  zoom: 7,
} as const;

export const CAMERA_COVERAGE_OVERVIEW = {
  lat: 39.5,
  lng: -98.35,
  zoom: 4,
} as const;

export const DEFAULT_CAMERA_STATES: CameraState[] = ["MS", "TN"];

const SUPPORTED_SET = new Set<string>(SUPPORTED_CAMERA_STATES);

export function isCameraState(value: string): value is CameraState {
  return SUPPORTED_SET.has(value);
}

export function inflateBounds(
  bounds: StateBounds,
  padDeg: number
): StateBounds {
  return {
    minLat: bounds.minLat - padDeg,
    maxLat: bounds.maxLat + padDeg,
    minLng: bounds.minLng - padDeg,
    maxLng: bounds.maxLng + padDeg,
  };
}

export function boundsIntersect(a: StateBounds, b: StateBounds): boolean {
  return !(
    a.maxLat < b.minLat ||
    a.minLat > b.maxLat ||
    a.maxLng < b.minLng ||
    a.minLng > b.maxLng
  );
}

export function pointInBounds(
  lat: number,
  lng: number,
  bounds: StateBounds
): boolean {
  return (
    lat >= bounds.minLat &&
    lat <= bounds.maxLat &&
    lng >= bounds.minLng &&
    lng <= bounds.maxLng
  );
}

/** True when the point is outside every supported camera state (with margin). */
export function isFarFromCameraStates(lat: number, lng: number): boolean {
  const pad = 1.25;
  for (const state of SUPPORTED_CAMERA_STATES) {
    if (pointInBounds(lat, lng, inflateBounds(STATE_BOUNDS[state], pad))) {
      return false;
    }
  }
  return true;
}

export function statesIntersectingBounds(
  bounds: StateBounds,
  padDeg = 0.6
): CameraState[] {
  const query = inflateBounds(bounds, padDeg);
  return SUPPORTED_CAMERA_STATES.filter((state) =>
    boundsIntersect(query, STATE_BOUNDS[state])
  );
}

export function statesIntersectingRadius(
  lat: number,
  lng: number,
  radiusKm: number,
  padKm = 40
): CameraState[] {
  const degLat = (radiusKm + padKm) / 111;
  const cos = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const degLng = (radiusKm + padKm) / (111 * cos);
  return statesIntersectingBounds(
    {
      minLat: lat - degLat,
      maxLat: lat + degLat,
      minLng: lng - degLng,
      maxLng: lng + degLng,
    },
    0.15
  );
}
