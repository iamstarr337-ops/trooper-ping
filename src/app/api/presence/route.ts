import { NextRequest, NextResponse } from "next/server";
import { attachDeviceCookie, resolveDeviceId } from "@/lib/device";
import { coarseLocation, recordPresence } from "@/lib/presence";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function POST(req: NextRequest) {
  const { deviceId, minted } = resolveDeviceId();
  const ipLimit = rateLimit(`presence:${clientKey(req)}`, 8, 60_000);
  const deviceLimit = rateLimit(`presence-device:${deviceId}`, 4, 60_000);
  const rl = !ipLimit.ok ? ipLimit : deviceLimit;
  if (!rl.ok) {
    const res = NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
    attachDeviceCookie(res, deviceId, minted);
    return res;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  const coarse = coarseLocation(Number(b.lat), Number(b.lng));
  if (!coarse) {
    return NextResponse.json(
      { error: "lat and lng are required and must be valid" },
      { status: 400 }
    );
  }

  await recordPresence(deviceId, coarse.lat, coarse.lng);

  const res = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "private, no-store" } }
  );
  attachDeviceCookie(res, deviceId, minted);
  return res;
}
