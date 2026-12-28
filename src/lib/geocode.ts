import { distanceKm, isValidLatLng } from "@/lib/geo";
import {
  labelForCategory,
  PLACES_ACCEPT_LANGUAGE,
  PLACES_USER_AGENT,
  placeDistanceKm,
  type PlaceResult,
} from "@/lib/places";
import {
  labelFromDisplayName,
  shortReverseLabel,
  type ReverseAddress,
} from "@/lib/reversePlace";

export const GEOCODE_TIMEOUT_MS = 4000;
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const SEARCH_CACHE_MAX = 200;
const SEARCH_RESULT_LIMIT = 8;
const DEDUPE_KM = 1.6;

export type SearchSource = "arcgis" | "nominatim" | "photon";
export type ReverseSource = "nominatim" | "arcgis";

export interface SearchOutcome {
  results: PlaceResult[];
  source: SearchSource | null;
}

export interface ReverseOutcome {
  label: string;
  source: ReverseSource;
}

interface CacheEntry {
  exp: number;
  outcome: SearchOutcome;
}

interface ArcgisCandidate {
  address?: string;
  score?: number;
  location?: { x?: number; y?: number };
  attributes?: {
    Type?: string;
    PlaceName?: string;
    Place_addr?: string;
    City?: string;
    Region?: string;
    Country?: string;
  };
}

interface ArcgisSearchResponse {
  candidates?: ArcgisCandidate[];
  error?: { message?: string };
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
    countrycode?: string;
    osm_key?: string;
    osm_value?: string;
    type?: string;
  };
}

interface NominatimReverse {
  name?: string;
  display_name?: string;
  error?: string;
  address?: ReverseAddress;
}

interface ArcgisReverseResponse {
  address?: {
    Match_addr?: string;
    LongLabel?: string;
    ShortLabel?: string;
    PlaceName?: string;
    Address?: string;
    Neighborhood?: string;
    District?: string;
    City?: string;
    Region?: string;
    RegionAbbr?: string;
  };
  error?: { message?: string };
}

const searchCache = new Map<string, CacheEntry>();
const searchInflight = new Map<string, Promise<SearchOutcome>>();

function geocodeHeaders(): HeadersInit {
  return {
    "User-Agent": PLACES_USER_AGENT,
    Accept: "application/json",
    "Accept-Language": PLACES_ACCEPT_LANGUAGE,
  };
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: geocodeHeaders(),
    cache: "no-store",
    signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`geocode ${res.status}`);
  }
  return (await res.json()) as T;
}

function originOf(
  lat?: number,
  lng?: number
): { lat: number; lng: number } | null {
  if (lat == null || lng == null) return null;
  return { lat, lng };
}

function normalizeQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, " ");
}

function searchCacheKey(q: string, lat?: number, lng?: number): string {
  const roundedLat = lat != null ? lat.toFixed(2) : "";
  const roundedLng = lng != null ? lng.toFixed(2) : "";
  return `${normalizeQuery(q)}|${roundedLat}|${roundedLng}`;
}

function readSearchCache(key: string): SearchOutcome | null {
  const hit = searchCache.get(key);
  if (!hit) return null;
  if (hit.exp <= Date.now()) {
    searchCache.delete(key);
    return null;
  }
  searchCache.delete(key);
  searchCache.set(key, hit);
  return hit.outcome;
}

function writeSearchCache(key: string, outcome: SearchOutcome) {
  if (searchCache.size >= SEARCH_CACHE_MAX) {
    const now = Date.now();
    searchCache.forEach((entry, entryKey) => {
      if (entry.exp <= now) searchCache.delete(entryKey);
    });
  }
  while (searchCache.size >= SEARCH_CACHE_MAX) {
    const oldest = searchCache.keys().next().value;
    if (oldest == null) break;
    searchCache.delete(oldest);
  }
  searchCache.set(key, {
    exp: Date.now() + SEARCH_CACHE_TTL_MS,
    outcome,
  });
}

function placeNameKey(place: PlaceResult): string {
  return place.name.trim().toLowerCase().replace(/\s+/g, " ");
}

function placeSubtitleKey(place: PlaceResult): string {
  return place.subtitle.trim().toLowerCase().replace(/\s+/g, " ");
}

export function dedupePlaces(places: PlaceResult[]): PlaceResult[] {
  const out: PlaceResult[] = [];
  for (const place of places) {
    const duplicate = out.some((kept) => {
      const sameSpot =
        kept.lat.toFixed(3) === place.lat.toFixed(3) &&
        kept.lng.toFixed(3) === place.lng.toFixed(3);
      if (sameSpot) return true;
      if (
        placeNameKey(kept) === placeNameKey(place) &&
        placeSubtitleKey(kept) === placeSubtitleKey(place)
      ) {
        return true;
      }
      if (placeNameKey(kept) !== placeNameKey(place)) return false;
      return distanceKm(kept.lat, kept.lng, place.lat, place.lng) <= DEDUPE_KM;
    });
    if (!duplicate) out.push(place);
  }
  return out;
}

function preferQueryCategory(q: string, places: PlaceResult[]): PlaceResult[] {
  if (!/\bairports?\b/i.test(q)) return places;
  return [...places].sort((a, b) => {
    const aAirport = /airport/i.test(a.category) ? 0 : 1;
    const bAirport = /airport/i.test(b.category) ? 0 : 1;
    return aAirport - bAirport;
  });
}

function finishResults(
  q: string,
  places: PlaceResult[],
  lat?: number,
  lng?: number
): PlaceResult[] {
  const origin = originOf(lat, lng);
  return preferQueryCategory(
    q,
    dedupePlaces(
      places.map((place) => ({
        ...place,
        distanceKm: placeDistanceKm(place.lat, place.lng, origin),
      }))
    )
  ).slice(0, SEARCH_RESULT_LIMIT);
}

async function searchArcgis(
  q: string,
  lat?: number,
  lng?: number
): Promise<PlaceResult[]> {
  const url = new URL(
    "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates"
  );
  url.searchParams.set("SingleLine", q);
  url.searchParams.set("f", "json");
  url.searchParams.set("maxLocations", "8");
  url.searchParams.set(
    "outFields",
    "PlaceName,Place_addr,Type,City,Region,Country"
  );
  url.searchParams.set("sourceCountry", "USA");
  if (lat != null && lng != null) {
    url.searchParams.set("location", `${lng},${lat}`);
  }
  const data = await fetchJson<ArcgisSearchResponse>(url.toString());
  if (data.error) throw new Error(data.error.message || "arcgis error");
  const origin = originOf(lat, lng);
  const out: PlaceResult[] = [];
  for (const candidate of data.candidates || []) {
    const plat = Number(candidate.location?.y);
    const plng = Number(candidate.location?.x);
    if (!isValidLatLng(plat, plng)) continue;
    const attrs = candidate.attributes || {};
    const address = (candidate.address || attrs.Place_addr || "").trim();
    const name =
      (attrs.PlaceName || "").trim() ||
      address.split(",")[0]?.trim() ||
      q;
    const subtitle =
      (attrs.Place_addr || "").trim() ||
      address ||
      [attrs.City, attrs.Region, attrs.Country].filter(Boolean).join(", ") ||
      name;
    out.push({
      id: `arcgis-${plng.toFixed(5)},${plat.toFixed(5)}-${name}`,
      name,
      subtitle,
      category: labelForCategory(attrs.Type, attrs.Type),
      lat: plat,
      lng: plng,
      distanceKm: placeDistanceKm(plat, plng, origin),
    });
  }
  return out;
}

async function searchArcgisPreferred(
  q: string,
  lat?: number,
  lng?: number
): Promise<PlaceResult[]> {
  if (lat == null || lng == null) {
    return searchArcgis(q);
  }
  const [biased, nationwide] = await Promise.allSettled([
    searchArcgis(q, lat, lng),
    searchArcgis(q),
  ]);
  const biasedHits = biased.status === "fulfilled" ? biased.value : [];
  const nationwideHits =
    nationwide.status === "fulfilled" ? nationwide.value : [];
  if (
    !biasedHits.length &&
    !nationwideHits.length &&
    biased.status === "rejected" &&
    nationwide.status === "rejected"
  ) {
    throw biased.reason instanceof Error
      ? biased.reason
      : new Error("arcgis error");
  }
  return dedupePlaces([...biasedHits, ...nationwideHits]);
}

async function searchNominatim(
  q: string,
  lat?: number,
  lng?: number
): Promise<PlaceResult[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", q);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "8");
  url.searchParams.set("countrycodes", "us");
  const data = await fetchJson<NominatimHit[] | { error?: string }>(
    url.toString()
  );
  if (!Array.isArray(data)) {
    throw new Error(data.error || "nominatim error");
  }
  const origin = originOf(lat, lng);
  const out: PlaceResult[] = [];
  for (const hit of data) {
    const plat = parseFloat(hit.lat || "");
    const plng = parseFloat(hit.lon || "");
    if (!isValidLatLng(plat, plng)) continue;
    const display = hit.display_name || hit.name || q;
    const name = hit.name || display.split(",")[0] || q;
    out.push({
      id: `nominatim-${hit.place_id || `${plat},${plng}`}`,
      name,
      subtitle: display,
      category: labelForCategory(hit.category, hit.type || hit.addresstype),
      lat: plat,
      lng: plng,
      distanceKm: placeDistanceKm(plat, plng, origin),
    });
  }
  return out;
}

function photonLooksUs(props: PhotonFeature["properties"]): boolean {
  const code = (props?.countrycode || "").trim().toLowerCase();
  if (code) return code === "us";
  const country = (props?.country || "").trim().toLowerCase();
  if (!country) return true;
  return country === "united states" || country === "usa" || country === "us";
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
  const data = await fetchJson<{ features?: PhotonFeature[] }>(url.toString());
  const origin = originOf(lat, lng);
  const out: PlaceResult[] = [];
  for (const feature of data.features || []) {
    const coords = feature.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const plng = coords[0];
    const plat = coords[1];
    if (!isValidLatLng(plat, plng)) continue;
    const props = feature.properties || {};
    if (!photonLooksUs(props)) continue;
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

async function runSearchChain(
  q: string,
  lat?: number,
  lng?: number
): Promise<SearchOutcome> {
  const providers: Array<{
    source: SearchSource;
    search: (query: string, plat?: number, plng?: number) => Promise<PlaceResult[]>;
  }> = [
    { source: "arcgis", search: searchArcgisPreferred },
    { source: "nominatim", search: searchNominatim },
    { source: "photon", search: searchPhoton },
  ];

  let sawSuccess = false;
  const errors: unknown[] = [];
  for (const provider of providers) {
    try {
      const hits = finishResults(q, await provider.search(q, lat, lng), lat, lng);
      sawSuccess = true;
      if (hits.length) {
        return { results: hits, source: provider.source };
      }
    } catch (error) {
      errors.push(error);
      console.error(`[geocode/search] ${provider.source}`, error);
    }
  }

  if (!sawSuccess) {
    const detail = errors
      .map((error) => (error instanceof Error ? error.message : String(error)))
      .join("; ");
    throw new Error(detail || "search_unavailable");
  }
  return { results: [], source: null };
}

export async function searchPlaces(
  q: string,
  lat?: number,
  lng?: number
): Promise<SearchOutcome> {
  const key = searchCacheKey(q, lat, lng);
  const cached = readSearchCache(key);
  if (cached) return cached;
  const pending = searchInflight.get(key);
  if (pending) return pending;

  const job = runSearchChain(q, lat, lng)
    .then((outcome) => {
      writeSearchCache(key, outcome);
      return outcome;
    })
    .finally(() => {
      searchInflight.delete(key);
    });
  searchInflight.set(key, job);
  return job;
}

export async function reverseNominatim(
  lat: number,
  lng: number
): Promise<string | null> {
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lng));
  url.searchParams.set("zoom", "18");
  url.searchParams.set("addressdetails", "1");
  const data = await fetchJson<NominatimReverse>(url.toString());
  if (data.error) return null;
  return (
    shortReverseLabel(data.address, data.name) ||
    labelFromDisplayName(data.display_name)
  );
}

export async function reverseArcgis(
  lat: number,
  lng: number
): Promise<string | null> {
  const url = new URL(
    "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode"
  );
  url.searchParams.set("location", `${lng},${lat}`);
  url.searchParams.set("f", "json");
  const data = await fetchJson<ArcgisReverseResponse>(url.toString());
  if (data.error) throw new Error(data.error.message || "arcgis reverse error");
  const address = data.address || {};
  const mapped: ReverseAddress = {
    road: address.Address || undefined,
    neighbourhood: address.Neighborhood || address.District || undefined,
    city: address.City || undefined,
    state: address.RegionAbbr || address.Region || undefined,
  };
  return (
    shortReverseLabel(mapped, address.PlaceName || address.ShortLabel) ||
    labelFromDisplayName(address.LongLabel || address.Match_addr)
  );
}
