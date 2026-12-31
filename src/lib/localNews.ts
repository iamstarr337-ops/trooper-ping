/**
 * Local headlines from the free Google News RSS search feed.
 * Headline, source, time, and link only. Cached 15+ minutes.
 */

import { PLACES_USER_AGENT } from "@/lib/places";
import { clipText } from "@/lib/roadAlertGeo";
import { nearestLargeCity } from "@/lib/usCities";
import { stateFromLatLng } from "@/lib/usState";

export const LOCAL_NEWS_CACHE_MS = 16 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
const HEADLINE_LIMIT = 5;

export interface NewsHeadline {
  title: string;
  source: string;
  publishedAt: string | null;
  link: string;
}

export interface LocalNewsSection {
  label: string;
  headlines: NewsHeadline[];
}

export interface LocalNewsPlace {
  city: string;
  state: string | null;
  headlines: NewsHeadline[];
  sections: LocalNewsSection[];
}

export interface LocalNewsResponse {
  current: LocalNewsPlace | null;
  destination: LocalNewsPlace | null;
  cached: boolean;
}

interface CacheEntry {
  payload: LocalNewsPlace | null;
  exp: number;
}

interface ResolvedPlace {
  city: string | null;
  county: string | null;
  state: string | null;
  stateName: string | null;
  inUs: boolean;
}

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "District of Columbia",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

/** Real US place names that end in x. USPS sometimes appends x to a ZIP city. */
const KEEP_TRAILING_X = new Set([
  "phoenix",
  "bronx",
  "essex",
  "fairfax",
  "lennox",
  "lenox",
  "halifax",
  "knox",
  "maddox",
  "wilcox",
  "lenox",
  "essex",
]);

const placeCache = new Map<string, { place: ResolvedPlace; exp: number }>();
const newsCache = new Map<string, CacheEntry>();
const placeInflight = new Map<string, Promise<ResolvedPlace>>();
const newsInflight = new Map<string, Promise<NewsHeadline[]>>();

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function tagText(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? decodeXml(match[1] || "") : "";
}

const LOW_VALUE_SOURCE =
  /\b(legacy|dignity memorial|tribute archive|funeral|obituar|pr newswire|business wire|globenewswire|ein presswire|accesswire|24-?7 press release|indeed|ziprecruiter|glassdoor|simplyhired|careerbuilder)\b/i;

const LOW_VALUE_TITLE =
  /\b(obituar(?:y|ies)|obits?|funeral|memorial service|press release|now hiring|job openings?|job listing|apply now)\b/i;

function storyKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isLowValueHeadline(title: string, source: string): boolean {
  if (LOW_VALUE_SOURCE.test(source) || LOW_VALUE_TITLE.test(title)) return true;
  if (/\bfuneral home\b/i.test(`${title} ${source}`)) return true;
  return false;
}

/**
 * ArcGIS returns the USPS preferred ZIP city. For some rural ZIPs that name
 * is a uniqueness token, not the town: 86035 is "Leuppx" for Leupp, AZ.
 */
export function cleanPlaceName(
  raw: string | null | undefined,
  addrType?: string | null
): string | null {
  const name = (raw || "").replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (/^\d{5}(-\d{4})?$/.test(name)) return null;
  const lower = name.toLowerCase();
  if (
    /x$/i.test(name) &&
    !KEEP_TRAILING_X.has(lower) &&
    ((addrType || "").toLowerCase() === "postal" || /px$/i.test(name))
  ) {
    const stripped = name.slice(0, -1).trim();
    if (stripped.length >= 3) return stripped;
  }
  return name;
}

function parseRss(xml: string, seen: Set<string>, limit: number): NewsHeadline[] {
  const items = Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/gi));
  const out: NewsHeadline[] = [];
  for (const item of items) {
    const block = item[1] || "";
    const rawTitle = tagText(block, "title");
    const link = tagText(block, "link");
    if (!rawTitle || !/^https?:\/\//i.test(link)) continue;
    const sourceTag = tagText(block, "source");
    let title = rawTitle;
    let source = sourceTag;
    const split = rawTitle.match(/^(.*) - ([^-]+)$/);
    if (!source && split) {
      title = split[1].trim();
      source = split[2].trim();
    } else if (split && source && rawTitle.endsWith(` - ${source}`)) {
      title = split[1].trim();
    }
    if (isLowValueHeadline(`${rawTitle} ${title}`, source || sourceTag)) continue;
    const key = storyKey(title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const pub = tagText(block, "pubDate");
    const publishedAt =
      pub && !Number.isNaN(Date.parse(pub)) ? new Date(pub).toISOString() : null;
    out.push({
      title: clipText(title, 140) || rawTitle,
      source: clipText(source || "News", 48) || "News",
      publishedAt,
      link,
    });
    if (out.length >= limit) break;
  }
  return out;
}

function stateNameOf(codeOrName: string | null): string | null {
  if (!codeOrName) return null;
  const upper = codeOrName.trim().toUpperCase();
  if (STATE_NAMES[upper]) return STATE_NAMES[upper];
  return codeOrName.trim() || null;
}

async function reversePlace(lat: number, lng: number): Promise<ResolvedPlace> {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const hit = placeCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.place;
  const pending = placeInflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    let city: string | null = null;
    let county: string | null = null;
    let state: string | null = null;
    let stateName: string | null = null;
    let inUs = false;

    try {
      const url = new URL(
        "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode"
      );
      url.searchParams.set("location", `${lng},${lat}`);
      url.searchParams.set("f", "json");
      const res = await fetch(url, {
        headers: { "User-Agent": PLACES_USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          address?: {
            City?: string;
            Subregion?: string;
            RegionAbbr?: string;
            Region?: string;
            CountryCode?: string;
            Addr_type?: string;
          };
        };
        const address = data.address || {};
        city = cleanPlaceName(address.City, address.Addr_type);
        county = (address.Subregion || "").trim() || null;
        state = (address.RegionAbbr || "").trim() || null;
        stateName = stateNameOf(address.Region || address.RegionAbbr || null);
        inUs = (address.CountryCode || "").toUpperCase() === "USA";
      }
    } catch {
      /* fall through */
    }

    if (!city || !county || !state) {
      try {
        const url = new URL("https://nominatim.openstreetmap.org/reverse");
        url.searchParams.set("format", "jsonv2");
        url.searchParams.set("lat", String(lat));
        url.searchParams.set("lon", String(lng));
        url.searchParams.set("zoom", "10");
        url.searchParams.set("addressdetails", "1");
        const res = await fetch(url, {
          headers: {
            "User-Agent": PLACES_USER_AGENT,
            Accept: "application/json",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            address?: {
              city?: string;
              town?: string;
              village?: string;
              hamlet?: string;
              county?: string;
              state?: string;
              country_code?: string;
            };
          };
          const address = data.address || {};
          city =
            city ||
            cleanPlaceName(
              address.city || address.town || address.village || address.hamlet
            );
          county = county || (address.county || "").trim() || null;
          stateName = stateName || (address.state || "").trim() || null;
          if ((address.country_code || "").toLowerCase() === "us") inUs = true;
        }
      } catch {
        /* ignore */
      }
    }

    if (!state) state = stateFromLatLng(lat, lng);
    if (!stateName) stateName = stateNameOf(state);
    if (state) inUs = true;

    const place: ResolvedPlace = { city, county, state, stateName, inUs };
    placeCache.set(key, {
      place,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });
    return place;
  })().finally(() => {
    placeInflight.delete(key);
  });

  placeInflight.set(key, job);
  return job;
}

async function fetchQueryNews(
  cacheKey: string,
  url: URL,
  seen: Set<string>,
  limit: number
): Promise<NewsHeadline[]> {
  const hit = newsCache.get(cacheKey);
  let headlines: NewsHeadline[] = [];
  if (hit && hit.exp > Date.now() && hit.payload) {
    headlines = hit.payload.headlines;
  } else {
    const pending = newsInflight.get(cacheKey);
    if (pending) {
      headlines = await pending;
    } else {
      const job = (async () => {
        try {
          const res = await fetch(url, {
            headers: {
              "User-Agent": PLACES_USER_AGENT,
              Accept: "application/rss+xml, application/xml, text/xml",
            },
            cache: "no-store",
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          });
          if (!res.ok) return [];
          const xml = await res.text();
          const parsed = parseRss(xml, new Set<string>(), 12);
          newsCache.set(cacheKey, {
            payload: {
              city: cacheKey,
              state: null,
              headlines: parsed,
              sections: [],
            },
            exp: Date.now() + LOCAL_NEWS_CACHE_MS,
          });
          return parsed;
        } catch {
          return [];
        }
      })().finally(() => {
        newsInflight.delete(cacheKey);
      });
      newsInflight.set(cacheKey, job);
      headlines = await job;
    }
  }

  const out: NewsHeadline[] = [];
  for (const item of headlines) {
    const key = storyKey(item.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

function searchUrl(query: string): URL {
  const url = new URL("https://news.google.com/rss/search");
  url.searchParams.set("q", query);
  url.searchParams.set("hl", "en-US");
  url.searchParams.set("gl", "US");
  url.searchParams.set("ceid", "US:en");
  return url;
}

function nationalUrl(): URL {
  const url = new URL("https://news.google.com/rss");
  url.searchParams.set("hl", "en-US");
  url.searchParams.set("gl", "US");
  url.searchParams.set("ceid", "US:en");
  return url;
}

async function lookupAreaNews(
  lat: number,
  lng: number
): Promise<LocalNewsPlace> {
  const place = await reversePlace(lat, lng);
  const seen = new Set<string>();
  const sections: LocalNewsSection[] = [];
  const headlines: NewsHeadline[] = [];

  const addLevel = async (
    label: string,
    cacheKey: string,
    url: URL
  ): Promise<void> => {
    if (headlines.length >= HEADLINE_LIMIT) return;
    const need = HEADLINE_LIMIT - headlines.length;
    const batch = await fetchQueryNews(cacheKey, url, seen, need);
    if (batch.length === 0) return;
    sections.push({ label, headlines: batch });
    headlines.push(...batch);
  };

  if (place.city) {
    const query = [place.city, place.state || place.stateName]
      .filter(Boolean)
      .join(" ");
    await addLevel(place.city, `city:${query.toLowerCase()}`, searchUrl(query));
  }

  if (place.county) {
    const query = [place.county, place.stateName || place.state]
      .filter(Boolean)
      .join(" ");
    await addLevel(
      place.county,
      `county:${query.toLowerCase()}`,
      searchUrl(query)
    );
  }

  const nearby = nearestLargeCity(lat, lng, place.city);
  if (nearby) {
    const query = `${nearby.name} ${nearby.state}`;
    await addLevel(
      nearby.name,
      `city:${query.toLowerCase()}`,
      searchUrl(query)
    );
  }

  if (place.stateName) {
    await addLevel(
      place.stateName,
      `state:${place.stateName.toLowerCase()}`,
      searchUrl(place.stateName)
    );
  }

  await addLevel("United States", "national:us", nationalUrl());

  const primary =
    place.city ||
    place.county ||
    nearby?.name ||
    place.stateName ||
    "United States";

  return {
    city: primary,
    state: place.state,
    headlines,
    sections,
  };
}

export async function lookupLocalNews(opts: {
  lat: number;
  lng: number;
  destLat?: number | null;
  destLng?: number | null;
}): Promise<LocalNewsResponse> {
  const current = await lookupAreaNews(opts.lat, opts.lng);

  let destination: LocalNewsPlace | null = null;
  if (
    opts.destLat != null &&
    opts.destLng != null &&
    Number.isFinite(opts.destLat) &&
    Number.isFinite(opts.destLng)
  ) {
    const dest = await lookupAreaNews(opts.destLat, opts.destLng);
    if (dest.city.toLowerCase() !== current.city.toLowerCase()) {
      destination = dest;
    }
  }

  return { current, destination, cached: false };
}
