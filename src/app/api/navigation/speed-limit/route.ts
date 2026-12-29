import { NextRequest, NextResponse } from "next/server";
import { isValidLatLng } from "@/lib/geo";
import { lookupOsmSpeedLimitMph } from "@/lib/overpassSpeedLimit";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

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
 * Free OSM posted speed limit for idle driving.
 * Max 1 request / 10s / client. Cached ~50 m / 24h on the server.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const lat = parseCoord(searchParams.get("lat"));
  const lng = parseCoord(searchParams.get("lng"));

  if (!isValidLatLng(lat, lng)) {
    return NextResponse.json(
      {
        error: "invalid_coordinates",
        message: "lat and lng must be valid coordinates.",
      },
      { status: 400 }
    );
  }

  const rl = rateLimit(`speedlimit:${clientKey(req)}`, 1, 10_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec, mph: null },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const mph = await lookupOsmSpeedLimitMph(lat, lng);
  return NextResponse.json(
    { mph, source: mph == null ? null : "osm" },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
