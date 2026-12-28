import { NextRequest, NextResponse } from "next/server";
import { isValidLatLng } from "@/lib/geo";
import { PLACES_USER_AGENT } from "@/lib/places";
import { rateLimit } from "@/lib/rateLimit";
import {
  formatCoordinateLabel,
  labelFromDisplayName,
  shortReverseLabel,
  type ReverseAddress,
} from "@/lib/reversePlace";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 10 * 60 * 1000;
const FAIL_TTL_MS = 20 * 1000;
const NOMINATIM_MIN_INTERVAL_MS = 1100;

interface CacheEntry {
  label: string | null;
  exp: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string | null>>();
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

interface NominatimReverse {
  name?: string;
  display_name?: string;
  error?: string;
  address?: ReverseAddress;
}

function remember(key: string, label: string | null) {
  if (cache.size > 500) {
    const now = Date.now();
    cache.forEach((entry, entryKey) => {
      if (entry.exp <= now) cache.delete(entryKey);
    });
  }
  cache.set(key, {
    label,
    exp: Date.now() + (label ? CACHE_TTL_MS : FAIL_TTL_MS),
  });
}

async function fetchNominatimLabel(lat: number, lng: number): Promise<string | null> {
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lng));
  url.searchParams.set("zoom", "18");
  url.searchParams.set("addressdetails", "1");
  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent": PLACES_USER_AGENT,
      Accept: "application/json",
      "Accept-Language": "en",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(2200),
  });
  if (!res.ok) throw new Error(`nominatim ${res.status}`);
  const data = (await res.json()) as NominatimReverse;
  if (data.error) return null;
  return (
    shortReverseLabel(data.address, data.name) ||
    labelFromDisplayName(data.display_name)
  );
}

function scheduleNominatim(lat: number, lng: number): Promise<string | null> {
  const queuedAt = Date.now();
  const run = nominatimChain.then(async () => {
    if (Date.now() - queuedAt > 1600) return null;
    const wait = Math.max(0, NOMINATIM_MIN_INTERVAL_MS - (Date.now() - lastNominatimAt));
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    if (Date.now() - queuedAt > 2000) return null;
    lastNominatimAt = Date.now();
    return fetchNominatimLabel(lat, lng);
  });
  nominatimChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function lookupLabel(lat: number, lng: number): Promise<string | null> {
  const key = cacheKey(lat, lng);
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.label;
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = scheduleNominatim(lat, lng)
    .then((label) => {
      remember(key, label);
      return label;
    })
    .catch(() => {
      remember(key, null);
      return null;
    })
    .finally(() => {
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
  try {
    const label = await lookupLabel(lat, lng);
    if (!label) {
      return NextResponse.json(coordinatePayload(lat, lng), {
        headers: { "Cache-Control": "private, max-age=15" },
      });
    }
    return NextResponse.json(
      { label, coordinates, source: "nominatim" },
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
