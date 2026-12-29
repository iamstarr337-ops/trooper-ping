/**
 * Server-only National Weather Service lookup.
 * Points cached 24h; hourly + alerts cached 10 min; both keyed by ~2 km grid.
 */

import {
  classifyAlertLevel,
  classifyForecast,
  summarizeAlertLevel,
  toFahrenheit,
  weatherGridCenter,
  weatherGridKey,
  type LocalWeather,
  type WeatherAlert,
  type WeatherHour,
  type WeatherResponse,
} from "@/lib/weather";

export const NWS_USER_AGENT = "TrooperPing (support@trooperping.com)";

const NWS_ORIGIN = "https://api.weather.gov";
const FETCH_TIMEOUT_MS = 8000;
const POINTS_TTL_MS = 24 * 60 * 60 * 1000;
const WEATHER_TTL_MS = 10 * 60 * 1000;
const FAIL_TTL_MS = 60 * 1000;
const CACHE_MAX = 1500;

interface PointsCacheEntry {
  forecastHourly: string | null;
  exp: number;
}

interface WeatherCacheEntry {
  payload: WeatherResponse;
  exp: number;
}

const pointsCache = new Map<string, PointsCacheEntry>();
const weatherCache = new Map<string, WeatherCacheEntry>();
const pointsInflight = new Map<string, Promise<string | null>>();
const weatherInflight = new Map<string, Promise<WeatherResponse>>();

function prune<T extends { exp: number }>(cache: Map<string, T>) {
  if (cache.size < CACHE_MAX) return;
  const now = Date.now();
  cache.forEach((entry, key) => {
    if (entry.exp <= now) cache.delete(key);
  });
  while (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest == null) break;
    cache.delete(oldest);
  }
}

function isNwsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === "api.weather.gov";
  } catch {
    return false;
  }
}

async function nwsFetch(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      headers: {
        "User-Agent": NWS_USER_AGENT,
        Accept: "application/geo+json",
      },
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

async function lookupForecastHourly(
  lat: number,
  lng: number
): Promise<string | null> {
  const key = weatherGridKey(lat, lng);
  const hit = pointsCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.forecastHourly;
  const pending = pointsInflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const center = weatherGridCenter(lat, lng);
    const url = `${NWS_ORIGIN}/points/${center.lat.toFixed(4)},${center.lng.toFixed(4)}`;
    try {
      const res = await nwsFetch(url);
      if (res.status === 404) {
        prune(pointsCache);
        pointsCache.set(key, {
          forecastHourly: null,
          exp: Date.now() + POINTS_TTL_MS,
        });
        return null;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as {
        properties?: { forecastHourly?: unknown };
      };
      const hourly =
        typeof data.properties?.forecastHourly === "string"
          ? data.properties.forecastHourly
          : null;
      const forecastHourly = hourly && isNwsUrl(hourly) ? hourly : null;
      prune(pointsCache);
      pointsCache.set(key, {
        forecastHourly,
        exp: Date.now() + (forecastHourly ? POINTS_TTL_MS : FAIL_TTL_MS),
      });
      return forecastHourly;
    } catch {
      return null;
    }
  })().finally(() => {
    pointsInflight.delete(key);
  });

  pointsInflight.set(key, job);
  return job;
}

interface HourlyPeriod {
  startTime?: unknown;
  isDaytime?: unknown;
  temperature?: unknown;
  temperatureUnit?: unknown;
  shortForecast?: unknown;
}

function parseHour(period: HourlyPeriod): WeatherHour | null {
  const temp = Number(period.temperature);
  if (!Number.isFinite(temp)) return null;
  const shortForecast =
    typeof period.shortForecast === "string" && period.shortForecast.trim()
      ? period.shortForecast.trim()
      : "Cloudy";
  const isDaytime = period.isDaytime !== false;
  const startTime =
    typeof period.startTime === "string" ? period.startTime : "";
  return {
    startTime,
    tempF: toFahrenheit(
      temp,
      typeof period.temperatureUnit === "string"
        ? period.temperatureUnit
        : "F"
    ),
    shortForecast,
    condition: classifyForecast(shortForecast, isDaytime),
    isDaytime,
  };
}

async function fetchHourly(url: string): Promise<WeatherHour[] | null> {
  const res = await nwsFetch(url);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    properties?: { periods?: HourlyPeriod[] };
  };
  const periods = Array.isArray(data.properties?.periods)
    ? data.properties.periods
    : [];
  const hours: WeatherHour[] = [];
  for (const period of periods) {
    const hour = parseHour(period);
    if (hour) hours.push(hour);
    if (hours.length >= 7) break;
  }
  return hours.length > 0 ? hours : null;
}

function clipText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

async function fetchAlerts(lat: number, lng: number): Promise<WeatherAlert[]> {
  const center = weatherGridCenter(lat, lng);
  const url = `${NWS_ORIGIN}/alerts/active?point=${center.lat.toFixed(4)},${center.lng.toFixed(4)}`;
  try {
    const res = await nwsFetch(url);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      features?: Array<{ properties?: Record<string, unknown> }>;
    };
    const features = Array.isArray(data.features) ? data.features : [];
    const alerts: WeatherAlert[] = [];
    for (const feature of features) {
      const props = feature.properties || {};
      const event = clipText(props.event, 80);
      if (!event) continue;
      const severity = clipText(props.severity, 24) || "Unknown";
      alerts.push({
        event,
        severity,
        headline: clipText(props.headline, 180) || event,
        description: clipText(props.description, 280),
        level: classifyAlertLevel(event, severity),
      });
      if (alerts.length >= 4) break;
    }
    return alerts;
  } catch {
    return [];
  }
}

async function loadWeather(lat: number, lng: number): Promise<WeatherResponse> {
  const forecastHourly = await lookupForecastHourly(lat, lng);
  if (!forecastHourly) return { available: false };

  try {
    const [hours, alerts] = await Promise.all([
      fetchHourly(forecastHourly),
      fetchAlerts(lat, lng),
    ]);
    if (!hours || hours.length === 0) return { available: false };
    const current = hours[0];
    const payload: LocalWeather = {
      available: true,
      tempF: current.tempF,
      shortForecast: current.shortForecast,
      condition: current.condition,
      isDaytime: current.isDaytime,
      hourly: hours.slice(1, 7),
      alerts,
      alertLevel: summarizeAlertLevel(alerts),
    };
    return payload;
  } catch {
    return { available: false };
  }
}

export async function lookupLocalWeather(
  lat: number,
  lng: number
): Promise<WeatherResponse> {
  const key = weatherGridKey(lat, lng);
  const hit = weatherCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.payload;
  const pending = weatherInflight.get(key);
  if (pending) return pending;

  const job = loadWeather(lat, lng)
    .then((payload) => {
      prune(weatherCache);
      weatherCache.set(key, {
        payload,
        exp:
          Date.now() +
          (payload.available ? WEATHER_TTL_MS : FAIL_TTL_MS),
      });
      return payload;
    })
    .finally(() => {
      weatherInflight.delete(key);
    });

  weatherInflight.set(key, job);
  return job;
}
