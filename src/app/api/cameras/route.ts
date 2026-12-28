import { NextRequest, NextResponse } from "next/server";
import {
  getCameras,
  CameraState,
  isCameraState,
  DEFAULT_CAMERA_STATES,
} from "@/lib/cameras";
import { isValidLatLng } from "@/lib/geo";
import { rateLimit } from "@/lib/rateLimit";
import type { StateBounds } from "@/lib/cameras/types";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

function parseStates(raw: string | null): CameraState[] | undefined {
  if (raw == null) return undefined;
  if (!raw.trim()) return [...DEFAULT_CAMERA_STATES];
  const parts = raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s): s is CameraState => isCameraState(s));
  return parts;
}

function parseBounds(searchParams: URLSearchParams): StateBounds | undefined {
  const minLatRaw = searchParams.get("minLat");
  const maxLatRaw = searchParams.get("maxLat");
  const minLngRaw = searchParams.get("minLng");
  const maxLngRaw = searchParams.get("maxLng");
  if (
    minLatRaw == null &&
    maxLatRaw == null &&
    minLngRaw == null &&
    maxLngRaw == null
  ) {
    return undefined;
  }
  const minLat = parseFloat(minLatRaw || "");
  const maxLat = parseFloat(maxLatRaw || "");
  const minLng = parseFloat(minLngRaw || "");
  const maxLng = parseFloat(maxLngRaw || "");
  if (
    !isValidLatLng(minLat, minLng) ||
    !isValidLatLng(maxLat, maxLng) ||
    minLat > maxLat ||
    minLng > maxLng
  ) {
    throw new Error("invalid_bounds");
  }
  const pad = 0.2;
  return {
    minLat: minLat - pad,
    maxLat: maxLat + pad,
    minLng: minLng - pad,
    maxLng: maxLng + pad,
  };
}

export async function GET(req: NextRequest) {
  const rl = rateLimit(`cameras:${clientKey(req)}`, 90, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const metaOnly =
    searchParams.get("meta") === "1" || searchParams.get("meta") === "true";
  const states = parseStates(searchParams.get("states"));
  const latRaw = searchParams.get("lat");
  const lngRaw = searchParams.get("lng");
  const radiusRaw = searchParams.get("radiusKm");

  let lat: number | undefined;
  let lng: number | undefined;
  let radiusKm: number | undefined;
  let bounds: StateBounds | undefined;

  try {
    bounds = parseBounds(searchParams);
  } catch {
    return NextResponse.json(
      { error: "minLat, maxLat, minLng, maxLng must form a valid viewport" },
      { status: 400 }
    );
  }

  if (latRaw != null || lngRaw != null || radiusRaw != null) {
    lat = parseFloat(latRaw || "");
    lng = parseFloat(lngRaw || "");
    radiusKm = parseFloat(radiusRaw || "50");
    if (!isValidLatLng(lat, lng)) {
      return NextResponse.json(
        { error: "lat and lng must be valid when filtering by radius" },
        { status: 400 }
      );
    }
    if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 800) {
      return NextResponse.json(
        { error: "radiusKm must be between 0 and 800" },
        { status: 400 }
      );
    }
  }

  if (states && states.length === 0 && searchParams.get("states")) {
    return NextResponse.json(
      { error: "no supported states requested" },
      { status: 400 }
    );
  }

  try {
    const data = await getCameras({
      states,
      lat,
      lng,
      radiusKm,
      bounds,
      metaOnly,
    });
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
      },
    });
  } catch (e) {
    console.error("[api/cameras]", e);
    return NextResponse.json(
      { error: "cameras_unavailable" },
      { status: 502 }
    );
  }
}
