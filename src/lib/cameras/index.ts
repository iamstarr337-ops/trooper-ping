import { distanceKm } from "@/lib/geo";
import { CAMERA_ADAPTERS } from "./registry";
import {
  Camera,
  CameraState,
  CAMERA_DISCLAIMER,
  CamerasResponse,
  DEFAULT_CAMERA_STATES,
  STATE_BOUNDS,
  STATE_CREDITS,
  SUPPORTED_CAMERA_STATES,
  StateBounds,
  isCameraState,
  statesIntersectingBounds,
  statesIntersectingRadius,
} from "./types";

const LIST_TTL_MS = 7 * 60_000;
const MAX_CACHED_STATES = 10;
const MAX_CAMERAS_RETURNED = 8_000;
const MAX_STATES_PER_REQUEST = 6;

interface ListCache {
  cameras: Camera[];
  fetchedAt: number;
}

const listCaches = new Map<string, ListCache>();
const inflight = new Map<string, Promise<Camera[]>>();

function touchCache(state: string, entry: ListCache) {
  listCaches.delete(state);
  listCaches.set(state, entry);
  while (listCaches.size > MAX_CACHED_STATES) {
    const oldest = listCaches.keys().next().value;
    if (!oldest) break;
    listCaches.delete(oldest);
  }
}

async function loadState(state: CameraState): Promise<Camera[]> {
  const cached = listCaches.get(state);
  if (cached && Date.now() - cached.fetchedAt < LIST_TTL_MS) {
    touchCache(state, cached);
    return cached.cameras;
  }
  const pending = inflight.get(state);
  if (pending) return pending;

  const adapter = CAMERA_ADAPTERS[state];
  const promise = adapter()
    .then((cameras) => {
      touchCache(state, { cameras, fetchedAt: Date.now() });
      return cameras;
    })
    .finally(() => {
      inflight.delete(state);
    });
  inflight.set(state, promise);
  return promise;
}

function nearestStates(
  states: CameraState[],
  lat: number,
  lng: number,
  max: number
): CameraState[] {
  if (states.length <= max) return states;
  return states
    .map((state) => {
      const b = STATE_BOUNDS[state];
      const clat = (b.minLat + b.maxLat) / 2;
      const clng = (b.minLng + b.maxLng) / 2;
      return { state, d: distanceKm(lat, lng, clat, clng) };
    })
    .sort((a, b) => a.d - b.d)
    .slice(0, max)
    .map((x) => x.state);
}

function resolveStates(opts: {
  states?: CameraState[];
  lat?: number;
  lng?: number;
  radiusKm?: number;
  bounds?: StateBounds;
}): CameraState[] {
  let states: CameraState[];
  if (opts.states?.length) {
    states = Array.from(new Set(opts.states.filter(isCameraState)));
  } else if (opts.bounds) {
    states = statesIntersectingBounds(opts.bounds);
  } else if (
    opts.lat != null &&
    opts.lng != null &&
    Number.isFinite(opts.lat) &&
    Number.isFinite(opts.lng)
  ) {
    const radius =
      opts.radiusKm != null && Number.isFinite(opts.radiusKm) && opts.radiusKm > 0
        ? opts.radiusKm
        : 80;
    states = statesIntersectingRadius(opts.lat, opts.lng, radius);
  } else {
    return [...DEFAULT_CAMERA_STATES];
  }

  const lat =
    opts.lat ??
    (opts.bounds ? (opts.bounds.minLat + opts.bounds.maxLat) / 2 : undefined);
  const lng =
    opts.lng ??
    (opts.bounds ? (opts.bounds.minLng + opts.bounds.maxLng) / 2 : undefined);
  if (lat != null && lng != null) {
    return nearestStates(states, lat, lng, MAX_STATES_PER_REQUEST);
  }
  return states.slice(0, MAX_STATES_PER_REQUEST);
}

function filterByRadius(
  cameras: Camera[],
  lat: number,
  lng: number,
  radiusKm: number
): Camera[] {
  return cameras.filter((c) => distanceKm(lat, lng, c.lat, c.lng) <= radiusKm);
}

function filterByBounds(cameras: Camera[], bounds: StateBounds): Camera[] {
  return cameras.filter(
    (c) =>
      c.lat >= bounds.minLat &&
      c.lat <= bounds.maxLat &&
      c.lng >= bounds.minLng &&
      c.lng <= bounds.maxLng
  );
}

function capCameras(
  cameras: Camera[],
  lat?: number,
  lng?: number
): Camera[] {
  if (cameras.length <= MAX_CAMERAS_RETURNED) return cameras;
  if (lat == null || lng == null) {
    return cameras.slice(0, MAX_CAMERAS_RETURNED);
  }
  return cameras
    .map((cam) => ({ cam, d: distanceKm(lat, lng, cam.lat, cam.lng) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, MAX_CAMERAS_RETURNED)
    .map((x) => x.cam);
}

export async function getCameras(opts: {
  states?: CameraState[];
  lat?: number;
  lng?: number;
  radiusKm?: number;
  bounds?: StateBounds;
  metaOnly?: boolean;
}): Promise<CamerasResponse> {
  if (opts.metaOnly) {
    return {
      cameras: [],
      credits: [],
      disclaimer: CAMERA_DISCLAIMER,
      counts: {},
      supportedStates: [...SUPPORTED_CAMERA_STATES],
      statesFetched: [],
    };
  }

  const states = resolveStates(opts);
  const results = await Promise.allSettled(states.map((s) => loadState(s)));
  let cameras: Camera[] = [];
  const counts: Partial<Record<CameraState, number>> = {};
  const credits: string[] = [];
  const statesFetched: CameraState[] = [];

  for (let i = 0; i < states.length; i++) {
    const state = states[i];
    const r = results[i];
    if (r.status === "fulfilled") {
      counts[state] = r.value.length;
      cameras = cameras.concat(r.value);
      credits.push(STATE_CREDITS[state]);
      statesFetched.push(state);
    } else {
      counts[state] = 0;
      console.error(`[cameras] ${state} fetch failed:`, r.reason);
    }
  }

  if (opts.bounds) {
    cameras = filterByBounds(cameras, opts.bounds);
  }

  if (
    opts.lat != null &&
    opts.lng != null &&
    opts.radiusKm != null &&
    Number.isFinite(opts.lat) &&
    Number.isFinite(opts.lng) &&
    Number.isFinite(opts.radiusKm) &&
    opts.radiusKm > 0
  ) {
    cameras = filterByRadius(cameras, opts.lat, opts.lng, opts.radiusKm);
  }

  const capLat =
    opts.lat ??
    (opts.bounds ? (opts.bounds.minLat + opts.bounds.maxLat) / 2 : undefined);
  const capLng =
    opts.lng ??
    (opts.bounds ? (opts.bounds.minLng + opts.bounds.maxLng) / 2 : undefined);
  cameras = capCameras(cameras, capLat, capLng);

  return {
    cameras,
    credits: Array.from(new Set(credits)),
    disclaimer: CAMERA_DISCLAIMER,
    counts,
    supportedStates: [...SUPPORTED_CAMERA_STATES],
    statesFetched,
  };
}

export async function getCameraById(id: string): Promise<Camera | null> {
  const prefix = id.split("-")[0]?.toUpperCase();
  if (!prefix || !isCameraState(prefix)) return null;
  const list = await getCameras({ states: [prefix] });
  return list.cameras.find((c) => c.id === id) || null;
}

export {
  CAMERA_DISCLAIMER,
  CREDIT_MS,
  CREDIT_TN,
  MID_SOUTH_OVERVIEW,
  CAMERA_COVERAGE_OVERVIEW,
  isFarFromCameraStates,
  SUPPORTED_CAMERA_STATES,
  CAMERA_STATE_COUNT,
  STATE_BOUNDS,
  STATE_CREDITS,
  DEFAULT_CAMERA_STATES,
  isCameraState,
} from "./types";
export type {
  Camera,
  CameraState,
  CamerasResponse,
  StateBounds,
} from "./types";
export { fetchMississippiBubble } from "./mississippi";
export { CAMERA_ADAPTERS, assertAdapterRegistry } from "./registry";
export {
  parseTxSnapshotId,
  fetchTexasSnapshotJpeg,
} from "./texas";
export { isAllowedProxyUrl } from "./proxyAllowlist";
