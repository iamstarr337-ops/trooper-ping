import { NextRequest, NextResponse } from "next/server";
import { distanceKm, isValidLatLng } from "@/lib/geo";
import {
  NAV_USER_AGENT,
  OSRM_ROUTE_BASE,
  normalizeOsrmRoutes,
  type OsrmRouteResponse,
} from "@/lib/navigation";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const OSRM_TIMEOUT_MS = 8000;
const SAME_POINT_KM = 0.02;

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

function parseCoord(value: string | null): number {
  if (value == null || value.trim() === "") return NaN;
  return Number(value);
}

/**
 * Free driving routes for Lite and Pro.
 * OSRM wants lng,lat; the query string uses lat,lng.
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
      return NextResponse.json(
        {
          error: "routing_unavailable",
          message: "Driving directions are temporarily unavailable.",
        },
        { status: 502 }
      );
    }
    payload = (await res.json()) as OsrmRouteResponse;
  } catch {
    return NextResponse.json(
      {
        error: "routing_unavailable",
        message: "Driving directions are temporarily unavailable.",
      },
      { status: 502 }
    );
  }

  if (payload.code && payload.code !== "Ok") {
    const noRoute =
      payload.code === "NoRoute" ||
      payload.code === "NoSegment" ||
      payload.code === "NoMatch";
    return NextResponse.json(
      {
        error: noRoute ? "no_route" : "routing_unavailable",
        message: noRoute
          ? "No driving route found to that place."
          : "Driving directions are temporarily unavailable.",
      },
      { status: noRoute ? 404 : 502 }
    );
  }

  const routes = normalizeOsrmRoutes(payload);
  if (routes.length === 0) {
    return NextResponse.json(
      {
        error: "no_route",
        message: "No driving route found to that place.",
      },
      { status: 404 }
    );
  }

  return NextResponse.json(
    { routes },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
