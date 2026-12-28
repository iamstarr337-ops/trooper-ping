import { NextRequest, NextResponse } from "next/server";
import { CAMERA_DISCLAIMER } from "@/lib/cameras";
import { resolveCameraFeed } from "@/lib/cameras/resolve";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function GET(req: NextRequest) {
  const rl = rateLimit(`cameras-resolve:${clientKey(req)}`, 90, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const id = (new URL(req.url).searchParams.get("id") || "").trim();
  if (!id || id.length > 180) {
    return NextResponse.json({ error: "invalid_camera" }, { status: 400 });
  }

  try {
    const camera = await resolveCameraFeed(id);
    if (!camera) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    return NextResponse.json(
      { camera, disclaimer: CAMERA_DISCLAIMER },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    console.error("[api/cameras/resolve]", e);
    return NextResponse.json(
      { error: "camera_unavailable" },
      { status: 502 }
    );
  }
}
