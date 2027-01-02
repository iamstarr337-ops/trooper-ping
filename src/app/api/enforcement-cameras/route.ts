import { NextRequest, NextResponse } from "next/server";
import {
  OSM_ATTRIBUTION,
  isValidEnforcementBbox,
  lookupEnforcementCameras,
} from "@/lib/enforcementCameras";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function GET(req: NextRequest) {
  const rl = rateLimit(`enforcement:${clientKey(req)}`, 40, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const bbox = {
    minLat: parseFloat(searchParams.get("minLat") || ""),
    maxLat: parseFloat(searchParams.get("maxLat") || ""),
    minLng: parseFloat(searchParams.get("minLng") || ""),
    maxLng: parseFloat(searchParams.get("maxLng") || ""),
  };
  if (!isValidEnforcementBbox(bbox)) {
    return NextResponse.json(
      { error: "minLat, maxLat, minLng, and maxLng are required" },
      { status: 400 }
    );
  }

  const result = await lookupEnforcementCameras(bbox);
  return NextResponse.json(
    {
      cameras: result.cameras,
      count: result.cameras.length,
      attribution: OSM_ATTRIBUTION,
      source: "OpenStreetMap",
      cached: result.cached,
      error: result.error,
    },
    {
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    }
  );
}
