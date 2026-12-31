import { NextRequest, NextResponse } from "next/server";
import { isValidLatLng } from "@/lib/geo";
import { LOCAL_NEWS_CACHE_MS, lookupLocalNews } from "@/lib/localNews";
import { rateLimit } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";

export const dynamic = "force-dynamic";

function parseCoord(value: string | null): number {
  if (value == null || value.trim() === "") return NaN;
  return Number(value);
}

/**
 * Top local headlines for the current city and optional destination city.
 * Google News RSS search. Headline, source, time, and link only.
 */
export async function GET(req: NextRequest) {
  const rl = rateLimit(`local-news:${clientIp(req)}`, 20, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const lat = parseCoord(searchParams.get("lat"));
  const lng = parseCoord(searchParams.get("lng"));
  if (!isValidLatLng(lat, lng)) {
    return NextResponse.json(
      { error: "invalid_coordinates" },
      { status: 400 }
    );
  }

  const destLat = parseCoord(searchParams.get("destLat"));
  const destLng = parseCoord(searchParams.get("destLng"));
  const hasDest = isValidLatLng(destLat, destLng);

  const payload = await lookupLocalNews({
    lat,
    lng,
    destLat: hasDest ? destLat : null,
    destLng: hasDest ? destLng : null,
  });

  const maxAge = Math.round(LOCAL_NEWS_CACHE_MS / 1000);
  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": `public, s-maxage=${maxAge}, stale-while-revalidate=${maxAge}`,
    },
  });
}
