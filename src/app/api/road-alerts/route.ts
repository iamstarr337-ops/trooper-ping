import { NextRequest, NextResponse } from "next/server";
import { isValidLatLng } from "@/lib/geo";
import { parseRouteParam } from "@/lib/roadAlertGeo";
import { lookupRoadAlerts } from "@/lib/roadAlertsLookup";
import { ROAD_ALERT_CACHE_MS } from "@/lib/roadAlertTypes";
import { rateLimit } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";

export const dynamic = "force-dynamic";

function parseCoord(value: string | null): number {
  if (value == null || value.trim() === "") return NaN;
  return Number(value);
}

/**
 * Road incidents near the driver and along a route.
 * Free public 511/DOT feeds + NWS corridor alerts. Cached several minutes.
 */
export async function GET(req: NextRequest) {
  const rl = rateLimit(`road-alerts:${clientIp(req)}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec, alerts: [] },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const lat = parseCoord(searchParams.get("lat"));
  const lng = parseCoord(searchParams.get("lng"));
  if (!isValidLatLng(lat, lng)) {
    return NextResponse.json(
      { error: "invalid_coordinates", alerts: [] },
      { status: 400 }
    );
  }

  const destLat = parseCoord(searchParams.get("destLat"));
  const destLng = parseCoord(searchParams.get("destLng"));
  const hasDest = isValidLatLng(destLat, destLng);
  const route = parseRouteParam(searchParams.get("route"));

  const payload = await lookupRoadAlerts({
    lat,
    lng,
    destLat: hasDest ? destLat : null,
    destLng: hasDest ? destLng : null,
    route,
  });

  const maxAge = Math.round(ROAD_ALERT_CACHE_MS / 1000);
  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": `public, s-maxage=${maxAge}, stale-while-revalidate=${maxAge}`,
    },
  });
}
