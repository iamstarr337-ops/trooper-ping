import { NextRequest, NextResponse } from "next/server";
import { isValidLatLng } from "@/lib/geo";
import { lookupLocalWeather } from "@/lib/nwsWeather";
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
 * Free local weather for the map chip.
 * NWS hourly + active alerts. Cached ~2 km / 10 min. Outside US: available false.
 */
export async function GET(req: NextRequest) {
  const rl = rateLimit(`weather:${clientKey(req)}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { available: false, error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const lat = parseCoord(searchParams.get("lat"));
  const lng = parseCoord(searchParams.get("lng"));
  if (!isValidLatLng(lat, lng)) {
    return NextResponse.json(
      { available: false, error: "invalid_coordinates" },
      { status: 400 }
    );
  }

  const payload = await lookupLocalWeather(lat, lng);
  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": payload.available
        ? "public, s-maxage=600, stale-while-revalidate=600"
        : "private, max-age=30",
    },
  });
}
