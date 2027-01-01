import { filterAlertsToArea, type QueryArea } from "@/lib/roadAlertGeo";
import { fetchProviderAlerts } from "@/lib/roadAlertProviders";
import { fetchCorridorWeatherAlerts } from "@/lib/nwsCorridor";
import {
  ROAD_ALERT_CACHE_MS,
  ROAD_ALERT_CORRIDOR_METERS,
  type RoadAlertsResponse,
} from "@/lib/roadAlertTypes";
import { isRoadAlertExpired } from "@/lib/roadAlertExpiry";

interface CacheEntry {
  payload: RoadAlertsResponse;
  exp: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<RoadAlertsResponse>>();

function cacheKey(area: QueryArea): string {
  const routeKey =
    area.route.length >= 2
      ? `${area.route[0]?.join(",")}:${area.route[area.route.length - 1]?.join(",")}:${area.route.length}`
      : "";
  return [
    area.lat.toFixed(2),
    area.lng.toFixed(2),
    area.destLat != null ? area.destLat.toFixed(2) : "",
    area.destLng != null ? area.destLng.toFixed(2) : "",
    routeKey,
  ].join("|");
}

export async function lookupRoadAlerts(
  area: QueryArea
): Promise<RoadAlertsResponse> {
  const key = cacheKey(area);
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) {
    return {
      ...hit.payload,
      cached: true,
      alerts: hit.payload.alerts.filter((alert) => !isRoadAlertExpired(alert)),
    };
  }
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const [feeds, weather] = await Promise.all([
      fetchProviderAlerts(area),
      fetchCorridorWeatherAlerts(area),
    ]);
    const alerts = filterAlertsToArea(
      [...feeds.alerts, ...weather].filter((alert) => !isRoadAlertExpired(alert)),
      area
    );
    const payload: RoadAlertsResponse = {
      alerts,
      providers: feeds.providers,
      cached: false,
      corridorKm: ROAD_ALERT_CORRIDOR_METERS / 1000,
    };
    cache.set(key, { payload, exp: Date.now() + ROAD_ALERT_CACHE_MS });
    if (cache.size > 400) {
      const now = Date.now();
      cache.forEach((entry, entryKey) => {
        if (entry.exp <= now) cache.delete(entryKey);
      });
    }
    return payload;
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, job);
  return job;
}
