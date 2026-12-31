/**
 * Local headlines from the free Google News RSS search feed.
 * Headline, source, time, and link only. Cached 15+ minutes.
 */

import { PLACES_USER_AGENT } from "@/lib/places";
import { clipText } from "@/lib/roadAlertGeo";

export const LOCAL_NEWS_CACHE_MS = 16 * 60 * 1000;
const FAIL_TTL_MS = 90 * 1000;
const FETCH_TIMEOUT_MS = 10_000;

export interface NewsHeadline {
  title: string;
  source: string;
  publishedAt: string | null;
  link: string;
}

export interface LocalNewsPlace {
  city: string;
  state: string | null;
  headlines: NewsHeadline[];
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

const cityCache = new Map<string, { city: string; state: string | null; exp: number }>();
const newsCache = new Map<string, CacheEntry>();
const cityInflight = new Map<string, Promise<{ city: string; state: string | null } | null>>();
const newsInflight = new Map<string, Promise<LocalNewsPlace | null>>();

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
    .replace(/\b(memphis|tennessee|tn)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isLowValueHeadline(title: string, source: string): boolean {
  if (LOW_VALUE_SOURCE.test(source) || LOW_VALUE_TITLE.test(title)) return true;
  if (/\bfuneral home\b/i.test(`${title} ${source}`)) return true;
  return false;
}

function parseRss(xml: string): NewsHeadline[] {
  const items = Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/gi));
  const out: NewsHeadline[] = [];
  const seen = new Set<string>();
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
    const publishedAt = pub && !Number.isNaN(Date.parse(pub)) ? new Date(pub).toISOString() : null;
    out.push({
      title: clipText(title, 140) || rawTitle,
      source: clipText(source || "News", 48) || "News",
      publishedAt,
      link,
    });
    if (out.length >= 5) break;
  }
  return out;
}

async function reverseCity(
  lat: number,
  lng: number
): Promise<{ city: string; state: string | null } | null> {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const hit = cityCache.get(key);
  if (hit && hit.exp > Date.now()) return { city: hit.city, state: hit.state };
  const pending = cityInflight.get(key);
  if (pending) return pending;

  const job = (async () => {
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
          address?: { City?: string; RegionAbbr?: string; Region?: string };
        };
        const city = (data.address?.City || "").trim();
        if (city) {
          const state =
            (data.address?.RegionAbbr || data.address?.Region || "").trim() ||
            null;
          cityCache.set(key, {
            city,
            state,
            exp: Date.now() + 24 * 60 * 60 * 1000,
          });
          return { city, state };
        }
      }
    } catch {
      /* fall through */
    }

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
            state?: string;
          };
        };
        const city = (
          data.address?.city ||
          data.address?.town ||
          data.address?.village ||
          ""
        ).trim();
        if (city) {
          const state = (data.address?.state || "").trim() || null;
          cityCache.set(key, {
            city,
            state,
            exp: Date.now() + 24 * 60 * 60 * 1000,
          });
          return { city, state };
        }
      }
    } catch {
      /* ignore */
    }
    return null;
  })().finally(() => {
    cityInflight.delete(key);
  });

  cityInflight.set(key, job);
  return job;
}

async function fetchCityNews(
  city: string,
  state: string | null
): Promise<LocalNewsPlace | null> {
  const query = [city, state].filter(Boolean).join(" ");
  const key = query.toLowerCase();
  const hit = newsCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.payload;
  const pending = newsInflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    try {
      const url = new URL("https://news.google.com/rss/search");
      url.searchParams.set("q", query);
      url.searchParams.set("hl", "en-US");
      url.searchParams.set("gl", "US");
      url.searchParams.set("ceid", "US:en");
      const res = await fetch(url, {
        headers: {
          "User-Agent": PLACES_USER_AGENT,
          Accept: "application/rss+xml, application/xml, text/xml",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        newsCache.set(key, { payload: null, exp: Date.now() + FAIL_TTL_MS });
        return null;
      }
      const xml = await res.text();
      const headlines = parseRss(xml);
      const payload: LocalNewsPlace = { city, state, headlines };
      newsCache.set(key, {
        payload,
        exp: Date.now() + LOCAL_NEWS_CACHE_MS,
      });
      return payload;
    } catch {
      newsCache.set(key, { payload: null, exp: Date.now() + FAIL_TTL_MS });
      return null;
    }
  })().finally(() => {
    newsInflight.delete(key);
  });

  newsInflight.set(key, job);
  return job;
}

export async function lookupLocalNews(opts: {
  lat: number;
  lng: number;
  destLat?: number | null;
  destLng?: number | null;
}): Promise<LocalNewsResponse> {
  const currentCity = await reverseCity(opts.lat, opts.lng);
  const current = currentCity
    ? await fetchCityNews(currentCity.city, currentCity.state)
    : null;

  let destination: LocalNewsPlace | null = null;
  if (
    opts.destLat != null &&
    opts.destLng != null &&
    Number.isFinite(opts.destLat) &&
    Number.isFinite(opts.destLng)
  ) {
    const destCity = await reverseCity(opts.destLat, opts.destLng);
    if (
      destCity &&
      (!currentCity ||
        destCity.city.toLowerCase() !== currentCity.city.toLowerCase())
    ) {
      destination = await fetchCityNews(destCity.city, destCity.state);
    }
  }

  return { current, destination, cached: false };
}
