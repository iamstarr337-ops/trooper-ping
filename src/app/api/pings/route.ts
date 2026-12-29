import { NextRequest, NextResponse } from "next/server";
import { createPing, getActivePings } from "@/lib/store";
import { distanceKm, isValidLatLng } from "@/lib/geo";
import { rateLimit } from "@/lib/rateLimit";
import { getSessionFromCookies } from "@/lib/session";
import {
  attachReporterCookie,
  resolveReporterIdentity,
} from "@/lib/reporter";
import {
  DEFAULT_RADIUS_KM,
  MAX_NOTE_LENGTH,
  parsePingType,
} from "@/lib/types";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const lat = parseFloat(searchParams.get("lat") || "");
  const lng = parseFloat(searchParams.get("lng") || "");
  const radiusKm = parseFloat(
    searchParams.get("radiusKm") || String(DEFAULT_RADIUS_KM)
  );

  if (!isValidLatLng(lat, lng)) {
    return NextResponse.json(
      { error: "lat and lng are required and must be valid" },
      { status: 400 }
    );
  }
  if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 200) {
    return NextResponse.json(
      { error: "radiusKm must be between 0 and 200" },
      { status: 400 }
    );
  }

  const rl = rateLimit(`get:${clientKey(req)}`, 120, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const { subscribed } = getSessionFromCookies();
  const active = getActivePings();
  const nearby = active.filter(
    (p) => distanceKm(lat, lng, p.lat, p.lng) <= radiusKm
  );
  const activeCount = active.length;
  const nearbyCount = nearby.length;
  const noStore = { headers: { "Cache-Control": "private, no-store" } };

  if (!subscribed) {
    return NextResponse.json(
      {
        gated: true,
        pings: [],
        activeCount,
        nearbyCount,
        subscribed: false,
      },
      noStore
    );
  }

  return NextResponse.json(
    {
      gated: false,
      pings: nearby,
      activeCount,
      nearbyCount,
      count: nearby.length,
      subscribed: true,
    },
    noStore
  );
}

export async function POST(req: NextRequest) {
  const identity = resolveReporterIdentity();
  const ipLimit = rateLimit(`post:${clientKey(req)}`, 5, 15 * 60_000);
  const userLimit = rateLimit(`post-user:${identity.reporterId}`, 4, 15 * 60_000);
  const hourLimit = rateLimit(`post-user-hour:${identity.reporterId}`, 8, 60 * 60_000);
  const rl = !ipLimit.ok ? ipLimit : !userLimit.ok ? userLimit : hourLimit;
  if (!rl.ok) {
    return attachReporterCookie(
      NextResponse.json(
        { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      ),
      identity
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  const lat = Number(b.lat);
  const lng = Number(b.lng);
  const type = parsePingType(b.type);
  const note =
    typeof b.note === "string" ? b.note.trim().slice(0, MAX_NOTE_LENGTH) : undefined;
  const anonymous = b.anonymous !== false;

  if (!isValidLatLng(lat, lng)) {
    return NextResponse.json({ error: "invalid_location" }, { status: 400 });
  }
  if (!type) {
    return NextResponse.json(
      { error: "type must be moving, parked, or speed_check" },
      { status: 400 }
    );
  }

  const ping = createPing({
    lat,
    lng,
    type,
    note: note || undefined,
    anonymous,
    reporterId: identity.reporterId,
  });
  const { subscribed } = getSessionFromCookies();

  // Lite reporters get a confirmation without echoing coordinates back.
  if (!subscribed) {
    return attachReporterCookie(
      NextResponse.json(
        {
          ok: true,
          ping: {
            id: ping.id,
            type: ping.type,
            createdAt: ping.createdAt,
            anonymous: ping.anonymous,
          },
        },
        { status: 201 }
      ),
      identity
    );
  }

  return attachReporterCookie(
    NextResponse.json({ ping }, { status: 201 }),
    identity
  );
}
