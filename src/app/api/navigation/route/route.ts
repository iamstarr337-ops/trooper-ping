import { NextRequest, NextResponse } from "next/server";
import { distanceKm, isValidLatLng } from "@/lib/geo";
import {
  fetchMapboxJson,
  MAPBOX_DIRECTIONS_TIMEOUT_MS,
  mapboxReady,
} from "@/lib/mapbox";
import {
  NAV_USER_AGENT,
  OSRM_ROUTE_BASE,
  mapboxDirectionsPath,
  normalizeMapboxRoutes,
  normalizeOsrmRoutes,
  type NavRoutePayload,
  type OsrmRouteResponse,
} from "@/lib/navigation";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const OSRM_TIMEOUT_MS = 8000;
const SAME_POINT_KM = 0.02;
const ROUTE_CACHE_TTL_MS = 60_000;
const ROUTE_CACHE_MAX = 200;

interface RouteCacheEntry {
  exp: number;
  payload: NavRoutePayload;
}

const routeCache = new Map<string, RouteCacheEntry>();
const routeInflight = new Map<string, Promise<NavRoutePayload | { error: string; status: number; message: string }>>();

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

function parseCoord(value: string | null): number {
  if (value == null || value.trim() === "") return NaN;
  return Number(value);
}

function cacheKey(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): string {
  return [
    fromLat.toFixed(4),
    fromLng.toFixed(4),
    toLat.toFixed(4),
    toLng.toFixed(4),
  ].join(",");
}

function readRouteCache(key: string): NavRoutePayload | null {
  const hit = routeCache.get(key);
  if (!hit) return null;
  if (hit.exp <= Date.now()) {
    routeCache.delete(key);
    return null;
  }
  routeCache.delete(key);
  routeCache.set(key, hit);
  return hit.payload;
}

function writeRouteCache(key: string, payload: NavRoutePayload) {
  if (routeCache.size >= ROUTE_CACHE_MAX) {
    const now = Date.now();
    routeCache.forEach((entry, entryKey) => {
      if (entry.exp <= now) routeCache.delete(entryKey);
    });
  }
  while (routeCache.size >= ROUTE_CACHE_MAX) {
    const oldest = routeCache.keys().next().value;
    if (oldest == null) break;
    routeCache.delete(oldest);
  }
  routeCache.set(key, {
    exp: Date.now() + ROUTE_CACHE_TTL_MS,
    payload,
  });
}

function noRoutePayload(code: string | undefined): boolean {
  return code === "NoRoute" || code === "NoSegment" || code === "NoMatch";
}

async function fetchOsrmRoutes(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<NavRoutePayload | { error: string; status: number; message: string }> {
  const url =
    `${OSRM_ROUTE_BASE}/${fromLng},${fromLat};${toLng},${toLat}` +
    "?overview=full&geometries=geojson&steps=true&alternatives=true";

  let payload: OsrmRouteResponse;
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": NAV_USER_AGENT,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(OSRM_TIMEOUT_MS),
    });
    if (!res.ok) {
      return {
        error: "routing_unavailable",
        status: 502,
        message: "Driving directions are temporarily unavailable.",
      };
    }
    payload = (await res.json()) as OsrmRouteResponse;
  } catch {
    return {
      error: "routing_unavailable",
      status: 502,
      message: "Driving directions are temporarily unavailable.",
    };
  }

  if (payload.code && payload.code !== "Ok") {
    const noRoute = noRoutePayload(payload.code);
    return {
      error: noRoute ? "no_route" : "routing_unavailable",
      status: noRoute ? 404 : 502,
      message: noRoute
        ? "No driving route found to that place."
        : "Driving directions are temporarily unavailable.",
    };
  }

  const routes = normalizeOsrmRoutes(payload);
  if (routes.length === 0) {
    return {
      error: "no_route",
      status: 404,
      message: "No driving route found to that place.",
    };
  }

  return { routes, provider: "osrm", trafficAware: false };
}

async function fetchMapboxRoutes(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<NavRoutePayload | null> {
  if (!(await mapboxReady())) return null;
  try {
    const payload = await fetchMapboxJson<OsrmRouteResponse>(
      mapboxDirectionsPath(fromLng, fromLat, toLng, toLat),
      MAPBOX_DIRECTIONS_TIMEOUT_MS
    );
    if (payload.code && payload.code !== "Ok") return null;
    const routes = normalizeMapboxRoutes(payload);
    if (routes.length === 0) return null;
    return { routes, provider: "mapbox", trafficAware: true };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "mapbox_error";
    console.error("[api/navigation/route] mapbox", detail);
    return null;
  }
}

async function resolveRoutes(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<NavRoutePayload | { error: string; status: number; message: string }> {
  const mapbox = await fetchMapboxRoutes(fromLat, fromLng, toLat, toLng);
  if (mapbox) return mapbox;
  return fetchOsrmRoutes(fromLat, fromLng, toLat, toLng);
}

/**
 * Free driving routes for Lite and Pro.
 * Prefers Mapbox driving-traffic when the server token is set and under cap,
 * then falls back to public OSRM. Query string uses lat,lng.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const fromLat = parseCoord(searchParams.get("fromLat"));
  const fromLng = parseCoord(searchParams.get("fromLng"));
  const toLat = parseCoord(searchParams.get("toLat"));
  const toLng = parseCoord(searchParams.get("toLng"));

  if (
    !isValidLatLng(fromLat, fromLng) ||
    !isValidLatLng(toLat, toLng)
  ) {
    return NextResponse.json(
      {
        error: "invalid_coordinates",
        message: "fromLat, fromLng, toLat, and toLng must be valid coordinates.",
      },
      { status: 400 }
    );
  }

  if (distanceKm(fromLat, fromLng, toLat, toLng) < SAME_POINT_KM) {
    return NextResponse.json(
      {
        error: "same_point",
        message: "Choose a destination away from your starting point.",
      },
      { status: 400 }
    );
  }

  const rl = rateLimit(`nav:${clientKey(req)}`, 40, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const key = cacheKey(fromLat, fromLng, toLat, toLng);
  const cached = readRouteCache(key);
  if (cached) {
    return NextResponse.json(cached, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const pending = routeInflight.get(key);
  const job =
    pending ??
    resolveRoutes(fromLat, fromLng, toLat, toLng).finally(() => {
      routeInflight.delete(key);
    });
  if (!pending) routeInflight.set(key, job);

  const result = await job;
  if ("error" in result) {
    return NextResponse.json(
      { error: result.error, message: result.message },
      { status: result.status }
    );
  }

  writeRouteCache(key, result);
  return NextResponse.json(result, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
