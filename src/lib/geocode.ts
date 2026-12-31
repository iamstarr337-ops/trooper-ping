import { distanceKm, isValidLatLng } from "@/lib/geo";
import {
  fetchMapboxJson,
  MAPBOX_GEOCODE_TIMEOUT_MS,
  mapboxReady,
} from "@/lib/mapbox";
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

export type SearchSource = "mapbox" | "arcgis" | "nominatim" | "photon";
export type ReverseSource = "mapbox" | "nominatim" | "arcgis" | "photon";

export interface ReversePoiOutcome {
  name: string | null;
  address: string | null;
  source: ReverseSource | null;
}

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

interface MapboxContextPart {
  name?: string;
}

interface MapboxGeocodeFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    mapbox_id?: string;
    feature_type?: string;
    name?: string;
    name_preferred?: string;
    place_formatted?: string;
    full_address?: string;
    coordinates?: { longitude?: number; latitude?: number };
    context?: {
      street?: MapboxContextPart;
      neighborhood?: MapboxContextPart;
      locality?: MapboxContextPart;
      place?: MapboxContextPart;
      district?: MapboxContextPart;
      region?: MapboxContextPart;
      country?: MapboxContextPart;
    };
  };
}

interface MapboxGeocodeResponse {
  features?: MapboxGeocodeFeature[];
  message?: string;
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

function mapboxFeaturePoint(
  feature: MapboxGeocodeFeature
): { lat: number; lng: number } | null {
  const props = feature.properties || {};
  const lat = Number(
    props.coordinates?.latitude ?? feature.geometry?.coordinates?.[1]
  );
  const lng = Number(
    props.coordinates?.longitude ?? feature.geometry?.coordinates?.[0]
  );
  if (!isValidLatLng(lat, lng)) return null;
  return { lat, lng };
}

async function searchMapbox(
  q: string,
  lat?: number,
  lng?: number
): Promise<PlaceResult[]> {
  if (!(await mapboxReady())) {
    throw new Error("mapbox_unavailable");
  }
  const params = new URLSearchParams({
    q,
    country: "US",
    limit: "8",
    language: "en",
  });
  if (lat != null && lng != null) {
    params.set("proximity", `${lng},${lat}`);
  }
  const data = await fetchMapboxJson<MapboxGeocodeResponse>(
    `/search/geocode/v6/forward?${params.toString()}`,
    MAPBOX_GEOCODE_TIMEOUT_MS
  );
  const origin = originOf(lat, lng);
  const out: PlaceResult[] = [];
  for (const feature of data.features || []) {
    const point = mapboxFeaturePoint(feature);
    if (!point) continue;
    const props = feature.properties || {};
    const name =
      (props.name_preferred || props.name || "").trim() || q;
    const subtitle =
      (props.full_address || props.place_formatted || "").trim() || name;
    out.push({
      id: `mapbox-${props.mapbox_id || `${point.lng.toFixed(5)},${point.lat.toFixed(5)}`}`,
      name,
      subtitle,
      category: labelForCategory(props.feature_type, props.feature_type),
      lat: point.lat,
      lng: point.lng,
      distanceKm: placeDistanceKm(point.lat, point.lng, origin),
    });
  }
  return out;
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
    { source: "mapbox", search: searchMapbox },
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
      if (
        provider.source === "mapbox" &&
        error instanceof Error &&
        error.message === "mapbox_unavailable"
      ) {
        continue;
      }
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

export async function reverseMapbox(
  lat: number,
  lng: number
): Promise<string | null> {
  if (!(await mapboxReady())) return null;
  const params = new URLSearchParams({
    longitude: String(lng),
    latitude: String(lat),
    language: "en",
    country: "US",
  });
  const data = await fetchMapboxJson<MapboxGeocodeResponse>(
    `/search/geocode/v6/reverse?${params.toString()}`,
    MAPBOX_GEOCODE_TIMEOUT_MS
  );
  const feature = (data.features || [])[0];
  if (!feature) return null;
  const props = feature.properties || {};
  const context = props.context || {};
  const mapped: ReverseAddress = {
    road: context.street?.name || (props.feature_type === "street" ? props.name : undefined),
    neighbourhood: context.neighborhood?.name || context.locality?.name,
    city: context.place?.name,
    state: context.region?.name,
  };
  return (
    shortReverseLabel(mapped, props.name_preferred || props.name) ||
    labelFromDisplayName(props.full_address || props.place_formatted)
  );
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

function compactAddress(parts: Array<string | null | undefined>): string | null {
  const text = parts
    .map((part) => (part || "").trim())
    .filter(Boolean)
    .join(", ");
  return text || null;
}

export async function reversePoiMapbox(
  lat: number,
  lng: number
): Promise<ReversePoiOutcome | null> {
  if (!(await mapboxReady())) return null;
  const params = new URLSearchParams({
    longitude: String(lng),
    latitude: String(lat),
    language: "en",
    country: "US",
    types: "poi",
    limit: "1",
  });
  const data = await fetchMapboxJson<MapboxGeocodeResponse>(
    `/search/geocode/v6/reverse?${params.toString()}`,
    MAPBOX_GEOCODE_TIMEOUT_MS
  );
  const feature = (data.features || [])[0];
  if (!feature) return null;
  const props = feature.properties || {};
  const name = (props.name_preferred || props.name || "").trim() || null;
  const address =
    (props.full_address || props.place_formatted || "").trim() || null;
  if (!name && !address) return null;
  return { name, address, source: "mapbox" };
}

export async function reversePoiNominatim(
  lat: number,
  lng: number
): Promise<ReversePoiOutcome | null> {
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lng));
  url.searchParams.set("zoom", "18");
  url.searchParams.set("addressdetails", "1");
  const data = await fetchJson<NominatimReverse>(url.toString());
  if (data.error) return null;
  const address = data.address || {};
  const road = address.road || address.pedestrian || address.footway;
  const name = (data.name || "").trim() || null;
  const line = compactAddress([
    road,
    address.city || address.town || address.village,
    address.state,
  ]);
  if (!name && !line && !data.display_name) return null;
  return {
    name,
    address: line || labelFromDisplayName(data.display_name),
    source: "nominatim",
  };
}

export async function reversePoiPhoton(
  lat: number,
  lng: number
): Promise<ReversePoiOutcome | null> {
  const url = new URL("https://photon.komoot.io/reverse");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lng));
  url.searchParams.set("lang", "en");
  const data = await fetchJson<{ features?: PhotonFeature[] }>(url.toString());
  const feature = (data.features || [])[0];
  const props = feature?.properties;
  if (!props) return null;
  const name = (props.name || "").trim() || null;
  const address = compactAddress([props.street, props.city, props.state]);
  if (!name && !address) return null;
  return { name, address, source: "photon" };
}

export async function reversePoiPlace(
  lat: number,
  lng: number
): Promise<ReversePoiOutcome> {
  try {
    const mapbox = await reversePoiMapbox(lat, lng);
    if (mapbox?.name || mapbox?.address) return mapbox;
  } catch (error) {
    console.error("[geocode/poi] mapbox", error);
  }
  try {
    const nominatim = await reversePoiNominatim(lat, lng);
    if (nominatim?.name || nominatim?.address) return nominatim;
  } catch (error) {
    console.error("[geocode/poi] nominatim", error);
  }
  try {
    const photon = await reversePoiPhoton(lat, lng);
    if (photon?.name || photon?.address) return photon;
  } catch (error) {
    console.error("[geocode/poi] photon", error);
  }
  return { name: null, address: null, source: null };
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
