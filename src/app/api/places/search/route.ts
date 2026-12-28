import { NextRequest, NextResponse } from "next/server";
import { isValidLatLng } from "@/lib/geo";
import { rateLimit } from "@/lib/rateLimit";
import {
  labelForCategory,
  placeDistanceKm,
  type PlaceResult,
} from "@/lib/places";

const PLACES_USER_AGENT =
  "TrooperPing/1.0 (place search; +https://trooperping.com; support@trooperping.com)";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    osm_type?: string;
    name?: string;
    street?: string;
    city?: string;
    state?: string;
    country?: string;
    osm_key?: string;
    osm_value?: string;
    type?: string;
  };
}

interface NominatimHit {
  place_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
  addresstype?: string;
}

async function searchPhoton(
  q: string,
  lat?: number,
  lng?: number
): Promise<PlaceResult[]> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "8");
  url.searchParams.set("lang", "en");
  if (lat != null && lng != null) {
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lng));
  }
  const res = await fetch(url.toString(), {
    headers: { "User-Agent": PLACES_USER_AGENT, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(1800),
  });
  if (!res.ok) throw new Error(`photon ${res.status}`);
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const origin =
    lat != null && lng != null ? { lat, lng } : null;
  const out: PlaceResult[] = [];
  for (const feature of data.features || []) {
    const coords = feature.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const plng = coords[0];
    const plat = coords[1];
    if (!isValidLatLng(plat, plng)) continue;
    const props = feature.properties || {};
    const name = props.name || props.street || q;
    const subtitle = [props.street, props.city, props.state, props.country]
      .filter(Boolean)
      .join(", ");
    out.push({
      id: `photon-${props.osm_type || "x"}-${props.osm_id || `${plat},${plng}`}`,
      name,
      subtitle: subtitle || name,
      category: labelForCategory(props.osm_key, props.osm_value || props.type),
      lat: plat,
      lng: plng,
      distanceKm: placeDistanceKm(plat, plng, origin),
    });
  }
  return out;
}

async function nominatimRequest(
  q: string,
  lat?: number,
  lng?: number,
  bounded = false
): Promise<PlaceResult[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", q);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "0");
  url.searchParams.set("limit", "20");
  url.searchParams.set("countrycodes", "us");
  if (lat != null && lng != null) {
    const d = 0.65;
    url.searchParams.set(
      "viewbox",
      `${lng - d},${lat + d},${lng + d},${lat - d}`
    );
    url.searchParams.set("bounded", bounded ? "1" : "0");
  }
  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent": PLACES_USER_AGENT,
      Accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`nominatim ${res.status}`);
  const data = (await res.json()) as NominatimHit[];
  const origin =
    lat != null && lng != null ? { lat, lng } : null;
  const out: PlaceResult[] = [];
  for (const hit of data || []) {
    const plat = parseFloat(hit.lat || "");
    const plng = parseFloat(hit.lon || "");
    if (!isValidLatLng(plat, plng)) continue;
    const display = hit.display_name || hit.name || q;
    const name = hit.name || display.split(",")[0] || q;
    out.push({
      id: `nominatim-${hit.place_id || `${plat},${plng}`}`,
      name,
      subtitle: display,
      category: labelForCategory(
        hit.category,
        hit.type || hit.addresstype
      ),
      lat: plat,
      lng: plng,
      distanceKm: placeDistanceKm(plat, plng, origin),
    });
  }
  return out;
}

function expandQuery(q: string): string[] {
  const key = q.trim().toLowerCase();
  const aliases: Record<string, string[]> = {
    "gas station": ["fuel", "gas station"],
    gas: ["fuel", "gas station"],
    fuel: ["fuel", "gas station"],
    "gas stations": ["fuel", "gas station"],
    restaurant: ["restaurant"],
    restaurants: ["restaurant"],
    hospital: ["hospital"],
    airport: ["airport"],
    parking: ["parking"],
  };
  return aliases[key] || [q];
}

function dedupePlaces(places: PlaceResult[]): PlaceResult[] {
  const seen = new Set<string>();
  const out: PlaceResult[] = [];
  for (const place of places) {
    const key = `${place.name.toLowerCase()}|${place.lat.toFixed(4)}|${place.lng.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(place);
  }
  return out;
}

async function searchNominatim(
  q: string,
  lat?: number,
  lng?: number
): Promise<PlaceResult[]> {
  const queries = expandQuery(q);
  const collected: PlaceResult[] = [];
  for (const query of queries) {
    if (lat != null && lng != null) {
      const local = await nominatimRequest(query, lat, lng, true);
      collected.push(...local);
      if (local.length < 3) {
        collected.push(...(await nominatimRequest(query, lat, lng, false)));
      }
    } else {
      collected.push(...(await nominatimRequest(query, lat, lng, false)));
    }
  }
  return dedupePlaces(collected);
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
    const [photon, nominatim] = await Promise.allSettled([
      searchPhoton(q, lat, lng),
      searchNominatim(q, lat, lng),
    ]);
    const photonHits =
      photon.status === "fulfilled" ? photon.value : [];
    const nominatimHits =
      nominatim.status === "fulfilled" ? nominatim.value : [];
    const results = dedupePlaces([...photonHits, ...nominatimHits])
      .sort((a, b) => {
        if (a.distanceKm == null && b.distanceKm == null) return 0;
        if (a.distanceKm == null) return 1;
        if (b.distanceKm == null) return -1;
        return a.distanceKm - b.distanceKm;
      })
      .slice(0, 8);
    if (!results.length && photon.status === "rejected" && nominatim.status === "rejected") {
      throw new Error("search_unavailable");
    }
    return NextResponse.json(
      { results, source: results[0]?.id.startsWith("photon-") ? "photon" : "nominatim" },
      { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" } }
    );
  } catch (e) {
    console.error("[api/places/search]", e);
    return NextResponse.json({ error: "search_unavailable" }, { status: 502 });
  }
}
