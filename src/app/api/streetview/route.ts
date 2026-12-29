import { NextRequest, NextResponse } from "next/server";
import { isValidLatLng } from "@/lib/geo";
import {
  lookupNearbyStreetImages,
  mapillaryConfigured,
} from "@/lib/mapillary";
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
 * Nearby Mapillary street-level photos. Token stays on the server.
 * Missing token or no imagery: `{ available: false, images: [] }`.
 */
export async function GET(req: NextRequest) {
  if (!mapillaryConfigured()) {
    return NextResponse.json(
      { available: false, images: [] },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const rl = rateLimit(`streetview:${clientKey(req)}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec, available: true, images: [] },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const lat = parseCoord(searchParams.get("lat"));
  const lng = parseCoord(searchParams.get("lng"));
  if (!isValidLatLng(lat, lng)) {
    return NextResponse.json(
      { error: "lat and lng are required and must be valid" },
      { status: 400 }
    );
  }

  const images = await lookupNearbyStreetImages(lat, lng);
  return NextResponse.json(
    { available: true, images },
    { headers: { "Cache-Control": "private, max-age=60" } }
  );
}
