import { NextRequest, NextResponse } from "next/server";
import { buildHeatmap } from "@/lib/heatmap";
import { isHeatmapFilter } from "@/lib/heatmapShared";
import { rateLimit } from "@/lib/rateLimit";
import { getSessionFromCookies } from "@/lib/session";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function GET(req: NextRequest) {
  const rl = rateLimit(`heatmap:${clientKey(req)}`, 60, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { searchParams } = new URL(req.url);
  const filterRaw = searchParams.get("filter") || "all";
  if (!isHeatmapFilter(filterRaw)) {
    return NextResponse.json(
      { error: "filter must be now, weekday_nights, weekends, or all" },
      { status: 400 }
    );
  }

  const tz = searchParams.get("tz") || undefined;
  const { subscribed } = getSessionFromCookies();
  const payload = buildHeatmap({
    filter: filterRaw,
    subscribed,
    timeZone: tz || undefined,
  });

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
