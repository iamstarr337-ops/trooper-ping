import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import {
  attachDeviceCookie,
  resolveDeviceId,
  setRefCookie,
} from "@/lib/device";
import { persistReferrer } from "@/lib/growth";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function POST(req: NextRequest) {
  const rl = rateLimit(`ref:${clientKey(req)}`, 30, 60 * 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const ref = (body as { ref?: unknown } | null)?.ref;
  const { deviceId, minted } = resolveDeviceId();
  const result = await persistReferrer(deviceId, ref);

  const res = NextResponse.json({
    ok: result.ok,
    stored: result.stored,
    reason: result.reason ?? null,
    ref: result.code ?? null,
  });
  attachDeviceCookie(res, deviceId, minted);
  if (result.ok && result.code) {
    setRefCookie(res, result.code);
  }
  return res;
}
