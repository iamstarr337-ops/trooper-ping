import { NextResponse } from "next/server";
import { mapboxConfigured, mapboxReady } from "@/lib/mapbox";
import { mapboxQuotaSnapshot } from "@/lib/mapboxQuota";

export const dynamic = "force-dynamic";

/**
 * Public routing health. Never includes the Mapbox token.
 * `provider` is the engine the next uncached request would try first.
 */
export async function GET() {
  const quota = await mapboxQuotaSnapshot();
  const mapboxActive = await mapboxReady();
  return NextResponse.json(
    {
      provider: mapboxActive ? "mapbox" : "osrm",
      trafficAware: mapboxActive,
      mapboxConfigured: mapboxConfigured(),
      month: quota.month,
      used: quota.used,
      cap: quota.cap,
      remaining: quota.remaining,
      capped: quota.capped,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
