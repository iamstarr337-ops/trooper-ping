import { NextRequest, NextResponse } from "next/server";
import { searchPlaces } from "@/lib/geocode";
import { isValidLatLng } from "@/lib/geo";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function GET(req: NextRequest) {
  const rl = rateLimit(`places:${clientKey(req)}`, 40, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") || "").trim();
  if (q.length < 2) {
    return NextResponse.json(
      { error: "q must be at least 2 characters" },
      { status: 400 }
    );
  }
  if (q.length > 120) {
    return NextResponse.json({ error: "q is too long" }, { status: 400 });
  }

  const latRaw = searchParams.get("lat");
  const lngRaw = searchParams.get("lng");
  let lat: number | undefined;
  let lng: number | undefined;
  if (latRaw != null || lngRaw != null) {
    lat = parseFloat(latRaw || "");
    lng = parseFloat(lngRaw || "");
    if (!isValidLatLng(lat, lng)) {
      return NextResponse.json(
        { error: "lat and lng must be valid when provided" },
        { status: 400 }
      );
    }
  }

  try {
    const { results, source } = await searchPlaces(q, lat, lng);
    return NextResponse.json(
      { results, source },
      { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" } }
    );
  } catch (e) {
    console.error("[api/places/search]", e);
    return NextResponse.json({ error: "search_unavailable" }, { status: 502 });
  }
}
