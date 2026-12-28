import { NextRequest, NextResponse } from "next/server";
import {
  reverseArcgis,
  reverseMapbox,
  reverseNominatim,
  reversePoiPlace,
} from "@/lib/geocode";
import { isValidLatLng } from "@/lib/geo";
import { rateLimit } from "@/lib/rateLimit";
import { formatCoordinateLabel } from "@/lib/reversePlace";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 10 * 60 * 1000;
const FAIL_TTL_MS = 20 * 1000;
const NOMINATIM_MIN_INTERVAL_MS = 1100;

type ReverseSource = "mapbox" | "nominatim" | "arcgis";

interface CacheEntry {
  label: string | null;
  source: ReverseSource | null;
  exp: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<
  string,
  Promise<{ label: string | null; source: ReverseSource | null }>
>();
let lastNominatimAt = 0;
let nominatimChain: Promise<unknown> = Promise.resolve();

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

function cacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

function coordinatePayload(lat: number, lng: number) {
  const coordinates = formatCoordinateLabel(lat, lng);
  return {
    label: coordinates,
    coordinates,
    source: "coordinates" as const,
  };
}

function remember(
  key: string,
  label: string | null,
  source: ReverseSource | null
) {
  if (cache.size > 500) {
    const now = Date.now();
    cache.forEach((entry, entryKey) => {
      if (entry.exp <= now) cache.delete(entryKey);
    });
  }
  cache.set(key, {
    label,
    source,
    exp: Date.now() + (label ? CACHE_TTL_MS : FAIL_TTL_MS),
  });
}

function scheduleNominatim(lat: number, lng: number): Promise<string | null> {
  const queuedAt = Date.now();
  const run = nominatimChain.then(async () => {
    if (Date.now() - queuedAt > 1600) {
      throw new Error("nominatim queue timeout");
    }
    const wait = Math.max(0, NOMINATIM_MIN_INTERVAL_MS - (Date.now() - lastNominatimAt));
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    if (Date.now() - queuedAt > 2500) {
      throw new Error("nominatim queue timeout");
    }
    lastNominatimAt = Date.now();
    return reverseNominatim(lat, lng);
  });
  nominatimChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function lookupLabel(
  lat: number,
  lng: number
): Promise<{ label: string | null; source: ReverseSource | null }> {
  const key = cacheKey(lat, lng);
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) {
    return { label: hit.label, source: hit.source };
  }
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    try {
      const mapboxLabel = await reverseMapbox(lat, lng);
      if (mapboxLabel) {
        remember(key, mapboxLabel, "mapbox");
        return { label: mapboxLabel, source: "mapbox" as const };
      }
    } catch (error) {
      console.error("[api/places/reverse] mapbox", error);
    }

    try {
      const nominatimLabel = await scheduleNominatim(lat, lng);
      if (nominatimLabel) {
        remember(key, nominatimLabel, "nominatim");
        return { label: nominatimLabel, source: "nominatim" as const };
      }
    } catch (error) {
      console.error("[api/places/reverse] nominatim", error);
    }

    try {
      const arcgisLabel = await reverseArcgis(lat, lng);
      if (arcgisLabel) {
        remember(key, arcgisLabel, "arcgis");
        return { label: arcgisLabel, source: "arcgis" as const };
      }
    } catch (error) {
      console.error("[api/places/reverse] arcgis", error);
    }

    remember(key, null, null);
    return { label: null, source: null };
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, job);
  return job;
}

export async function GET(req: NextRequest) {
  const rl = rateLimit(`reverse:${clientKey(req)}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const lat = parseFloat(searchParams.get("lat") || "");
  const lng = parseFloat(searchParams.get("lng") || "");
  if (!isValidLatLng(lat, lng)) {
    return NextResponse.json(
      { error: "lat and lng are required and must be valid" },
      { status: 400 }
    );
  }

  const coordinates = formatCoordinateLabel(lat, lng);
  const wantsPoi = searchParams.get("poi") === "1";
  if (wantsPoi) {
    try {
      const poi = await reversePoiPlace(lat, lng);
      return NextResponse.json(
        {
          name: poi.name,
          address: poi.address,
          label: poi.name || poi.address || coordinates,
          coordinates,
          source: poi.source || "coordinates",
        },
        {
          headers: {
            "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400",
          },
        }
      );
    } catch {
      return NextResponse.json({
        name: null,
        address: null,
        ...coordinatePayload(lat, lng),
      });
    }
  }

  try {
    const { label, source } = await lookupLabel(lat, lng);
    if (!label || !source) {
      return NextResponse.json(coordinatePayload(lat, lng), {
        headers: { "Cache-Control": "private, max-age=15" },
      });
    }
    return NextResponse.json(
      { label, coordinates, source },
      {
        headers: {
          "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400",
        },
      }
    );
  } catch {
    return NextResponse.json(coordinatePayload(lat, lng));
  }
}
