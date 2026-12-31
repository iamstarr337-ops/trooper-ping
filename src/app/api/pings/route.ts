import { NextRequest, NextResponse } from "next/server";
import { createPing, getActivePings } from "@/lib/store";
import { distanceKm, isValidLatLng } from "@/lib/geo";
import { rateLimit } from "@/lib/rateLimit";
import { getSessionFromCookies } from "@/lib/session";
import {
  attachDeviceCookie,
  readRefFromCookies,
  resolveDeviceId,
} from "@/lib/device";
import {
  activeGrantExpiresAt,
  ensureGrowthUser,
  getGrowthUser,
  recordFirstPing,
} from "@/lib/growth";
import { settleInviteReward } from "@/lib/inviteRewards";
import { phoneVerificationAvailable } from "@/lib/sms";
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

  const { deviceId, minted } = resolveDeviceId();
  await ensureGrowthUser(deviceId);
  const access = await getSessionFromCookies();
  const grantExpiresAt = await activeGrantExpiresAt({
    deviceId,
    customerId: access.session?.customerId,
  });
  const subscribed = access.stripeSubscribed || Boolean(grantExpiresAt);
  const active = await getActivePings();
  const nearby = active.filter(
    (p) => distanceKm(lat, lng, p.lat, p.lng) <= radiusKm
  );
  const activeCount = active.length;
  const nearbyCount = nearby.length;
  const noStore = { headers: { "Cache-Control": "private, no-store" } };

  if (!subscribed) {
    const res = NextResponse.json(
      {
        gated: true,
        pings: [],
        activeCount,
        nearbyCount,
        subscribed: false,
      },
      noStore
    );
    attachDeviceCookie(res, deviceId, minted);
    return res;
  }

  const res = NextResponse.json(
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
  attachDeviceCookie(res, deviceId, minted);
  return res;
}

export async function POST(req: NextRequest) {
  const identity = await resolveReporterIdentity();
  const ipLimit = rateLimit(`post:${clientKey(req)}`, 5, 15 * 60_000);
  const userLimit = rateLimit(`post-user:${identity.reporterId}`, 4, 15 * 60_000);
  const hourLimit = rateLimit(`post-user-hour:${identity.reporterId}`, 8, 60 * 60_000);
  const rl = !ipLimit.ok ? ipLimit : !userLimit.ok ? userLimit : hourLimit;
  if (!rl.ok) {
    const res = NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
    attachDeviceCookie(res, identity.deviceId, identity.deviceMinted);
    return attachReporterCookie(res, identity);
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

  const ping = await createPing({
    lat,
    lng,
    type,
    note: note || undefined,
    anonymous,
    reporterId: identity.reporterId,
  });
  const deviceId = identity.deviceId;
  const minted = identity.deviceMinted;
  const access = await getSessionFromCookies();
  const refFromBody = typeof b.ref === "string" ? b.ref : null;
  const growth = await recordFirstPing(deviceId, {
    customerId: access.session?.customerId,
    refCode: readRefFromCookies() || refFromBody,
  });
  const user = await getGrowthUser(deviceId);
  let inviteRewardGranted = growth.inviteRewardGranted;
  if (user?.phoneVerifiedAt && user.inviteRewardPending) {
    const settled = await settleInviteReward(deviceId);
    inviteRewardGranted = settled.granted;
  }
  const subscribed = access.stripeSubscribed || Boolean(growth.grantExpiresAt);
  const inviteVerificationNeeded = Boolean(
    phoneVerificationAvailable() &&
      user?.referredByDeviceId &&
      user.firstPingAt &&
      !user.phoneVerifiedAt &&
      user.inviteRewardPending
  );

  const growthPayload = {
    firstPing: growth.firstPing,
    earlyReporterGranted: growth.earlyReporterGranted,
    inviteRewardGranted,
    inviteRewardQueued: Boolean(user?.inviteRewardPending) && !inviteRewardGranted,
    inviteVerificationNeeded,
    grantExpiresAt: growth.grantExpiresAt,
    earlyReporterRemaining: growth.earlyReporterRemaining,
    subscribed,
  };

  // Lite reporters get a confirmation without echoing coordinates back.
  if (!subscribed) {
    const res = NextResponse.json(
      {
        ok: true,
        ping: {
          id: ping.id,
          type: ping.type,
          createdAt: ping.createdAt,
          anonymous: ping.anonymous,
        },
        growth: growthPayload,
      },
      { status: 201 }
    );
    attachDeviceCookie(res, deviceId, minted);
    return attachReporterCookie(res, identity);
  }

  const res = NextResponse.json({ ping, growth: growthPayload }, { status: 201 });
  attachDeviceCookie(res, deviceId, minted);
  return attachReporterCookie(res, identity);
}
