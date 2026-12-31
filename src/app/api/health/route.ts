import { NextRequest, NextResponse } from "next/server";
import { isValidLatLng } from "@/lib/geo";
import { lookupLocalNews } from "@/lib/localNews";
import { providerListPublic } from "@/lib/roadAlertProviders";
import { lookupRoadAlerts } from "@/lib/roadAlertsLookup";

export const dynamic = "force-dynamic";

/**
 * Health check for the road-alert and local-news endpoints.
 * Optional ?lat=&lng= probes live data (defaults to a provider listing).
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const lat = Number(searchParams.get("lat"));
  const lng = Number(searchParams.get("lng"));
  const probe = isValidLatLng(lat, lng);

  const providers = providerListPublic();
  let roadAlerts: {
    ok: boolean;
    path: string;
    alertCount?: number;
    providers?: unknown;
    error?: string;
  } = { ok: true, path: "/api/road-alerts" };
  let localNews: {
    ok: boolean;
    path: string;
    city?: string | null;
    headlineCount?: number;
    error?: string;
  } = { ok: true, path: "/api/local-news" };

  if (probe) {
    try {
      const payload = await lookupRoadAlerts({
        lat,
        lng,
        destLat: null,
        destLng: null,
        route: [],
      });
      roadAlerts = {
        ok: payload.providers.some((provider) => provider.ok && !provider.skipped),
        path: "/api/road-alerts",
        alertCount: payload.alerts.length,
        providers: payload.providers,
      };
    } catch (error) {
      roadAlerts = {
        ok: false,
        path: "/api/road-alerts",
        error: error instanceof Error ? error.message : "road alerts failed",
      };
    }

    try {
      const news = await lookupLocalNews({ lat, lng });
      localNews = {
        ok: Boolean(news.current && news.current.headlines.length > 0),
        path: "/api/local-news",
        city: news.current?.city ?? null,
        headlineCount: news.current?.headlines.length ?? 0,
      };
    } catch (error) {
      localNews = {
        ok: false,
        path: "/api/local-news",
        error: error instanceof Error ? error.message : "local news failed",
      };
    }
  }

  const ok = roadAlerts.ok && localNews.ok;
  return NextResponse.json(
    {
      ok,
      service: "trooper-ping",
      checks: {
        roadAlerts,
        localNews,
      },
      providers,
    },
    { status: ok ? 200 : 503 }
  );
}
