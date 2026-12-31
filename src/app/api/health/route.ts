import { NextResponse } from "next/server";
import { lookupLocalNews } from "@/lib/localNews";
import { providerListPublic } from "@/lib/roadAlertProviders";
import { lookupRoadAlerts } from "@/lib/roadAlertsLookup";

export const dynamic = "force-dynamic";

/** Fixed probe point so /api/health works without query coordinates. */
const HEALTH_LAT = 35.15;
const HEALTH_LNG = -90.05;

/**
 * Health check for the road-alert and local-news endpoints.
 * Always probes Memphis. ok is true when providers respond, even if that
 * location currently has 0 nearby alerts.
 */
export async function GET() {
  const providers = providerListPublic();
  let roadAlerts: {
    ok: boolean;
    path: string;
    lat: number;
    lng: number;
    alertCount?: number;
    providers?: unknown;
    error?: string;
  } = {
    ok: false,
    path: "/api/road-alerts",
    lat: HEALTH_LAT,
    lng: HEALTH_LNG,
  };
  let localNews: {
    ok: boolean;
    path: string;
    lat: number;
    lng: number;
    city?: string | null;
    headlineCount?: number;
    error?: string;
  } = {
    ok: false,
    path: "/api/local-news",
    lat: HEALTH_LAT,
    lng: HEALTH_LNG,
  };

  try {
    const payload = await lookupRoadAlerts({
      lat: HEALTH_LAT,
      lng: HEALTH_LNG,
      destLat: null,
      destLng: null,
      route: [],
    });
    roadAlerts = {
      ok: payload.providers.some((provider) => provider.ok && !provider.skipped),
      path: "/api/road-alerts",
      lat: HEALTH_LAT,
      lng: HEALTH_LNG,
      alertCount: payload.alerts.length,
      providers: payload.providers,
    };
  } catch (error) {
    roadAlerts = {
      ok: false,
      path: "/api/road-alerts",
      lat: HEALTH_LAT,
      lng: HEALTH_LNG,
      error: error instanceof Error ? error.message : "road alerts failed",
    };
  }

  try {
    const news = await lookupLocalNews({ lat: HEALTH_LAT, lng: HEALTH_LNG });
    localNews = {
      ok: Boolean(news.current?.city),
      path: "/api/local-news",
      lat: HEALTH_LAT,
      lng: HEALTH_LNG,
      city: news.current?.city ?? null,
      headlineCount: news.current?.headlines.length ?? 0,
    };
  } catch (error) {
    localNews = {
      ok: false,
      path: "/api/local-news",
      lat: HEALTH_LAT,
      lng: HEALTH_LNG,
      error: error instanceof Error ? error.message : "local news failed",
    };
  }

  const ok = roadAlerts.ok && localNews.ok;
  return NextResponse.json(
    {
      ok,
      service: "trooper-ping",
      probe: { lat: HEALTH_LAT, lng: HEALTH_LNG, city: "Memphis" },
      checks: {
        roadAlerts,
        localNews,
      },
      providers,
    },
    { status: ok ? 200 : 503 }
  );
}
