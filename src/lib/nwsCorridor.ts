/**
 * NWS active alerts sampled along a drive corridor.
 * Reuses the same User-Agent as the weather chip. Cached ~10 min per ~2 km cell.
 */

import { NWS_USER_AGENT } from "@/lib/nwsWeather";
import {
  clipText,
  sampleRoute,
  titleForKind,
  type QueryArea,
} from "@/lib/roadAlertGeo";
import type { RawRoadAlert } from "@/lib/roadAlertProviders";
import { weatherGridCenter, weatherGridKey } from "@/lib/weather";

const NWS_ORIGIN = "https://api.weather.gov";
const ALERT_TTL_MS = 10 * 60 * 1000;
const FAIL_TTL_MS = 60 * 1000;

interface CacheEntry {
  alerts: RawRoadAlert[];
  exp: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<RawRoadAlert[]>>();

function roadRelevant(event: string, severity: string): boolean {
  const name = event.toLowerCase();
  const sev = severity.toLowerCase();
  if (sev === "extreme" || sev === "severe") return true;
  return /\b(warning|watch|tornado|thunder|flood|winter|ice|snow|blizzard|wind|hurricane|tropical|fog|dust)\b/.test(
    name
  );
}

async function fetchPointAlerts(lat: number, lng: number): Promise<RawRoadAlert[]> {
  const key = weatherGridKey(lat, lng);
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.alerts;
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const center = weatherGridCenter(lat, lng);
    const url = `${NWS_ORIGIN}/alerts/active?point=${center.lat.toFixed(4)},${center.lng.toFixed(4)}`;
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": NWS_USER_AGENT,
          Accept: "application/geo+json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        cache.set(key, { alerts: [], exp: Date.now() + FAIL_TTL_MS });
        return [];
      }
      const data = (await res.json()) as {
        features?: Array<{
          id?: string;
          properties?: Record<string, unknown>;
          geometry?: { type?: string; coordinates?: unknown } | null;
        }>;
      };
      const features = Array.isArray(data.features) ? data.features : [];
      const alerts: RawRoadAlert[] = [];
      for (const feature of features) {
        const props = feature.properties || {};
        const event = clipText(props.event, 80);
        if (!event) continue;
        const severity = clipText(props.severity, 24) || "Unknown";
        if (!roadRelevant(event, severity)) continue;
        const headline = clipText(props.headline, 160) || event;
        alerts.push({
          id: `nws:${feature.id || `${key}:${event}`}`,
          kind: "weather",
          severity: "severe",
          title: titleForKind("weather"),
          detail: headline,
          road: event,
          lat: center.lat,
          lng: center.lng,
          source: "National Weather Service",
          sourceUrl: "https://www.weather.gov/",
          endsAt:
            typeof props.ends === "string"
              ? props.ends
              : typeof props.expires === "string"
                ? props.expires
                : null,
        });
        if (alerts.length >= 4) break;
      }
      cache.set(key, { alerts, exp: Date.now() + ALERT_TTL_MS });
      return alerts;
    } catch {
      cache.set(key, { alerts: [], exp: Date.now() + FAIL_TTL_MS });
      return [];
    }
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, job);
  return job;
}

export async function fetchCorridorWeatherAlerts(
  area: QueryArea
): Promise<RawRoadAlert[]> {
  const points = [{ lat: area.lat, lng: area.lng }];
  if (area.destLat != null && area.destLng != null) {
    points.push({ lat: area.destLat, lng: area.destLng });
  }
  if (area.route.length >= 2) {
    points.push(...sampleRoute(area.route, 28, 6));
  }
  const unique = new Map<string, { lat: number; lng: number }>();
  for (const point of points) {
    unique.set(weatherGridKey(point.lat, point.lng), point);
  }
  const batches = await Promise.all(
    Array.from(unique.values()).map((point) =>
      fetchPointAlerts(point.lat, point.lng)
    )
  );
  const seen = new Set<string>();
  const out: RawRoadAlert[] = [];
  for (const batch of batches) {
    for (const alert of batch) {
      const dedupe = `${alert.road}|${alert.detail}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      out.push(alert);
    }
  }
  return out;
}
