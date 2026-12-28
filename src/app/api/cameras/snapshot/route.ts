import { NextRequest, NextResponse } from "next/server";
import { CAMERA_USER_AGENT } from "@/lib/cameras/fetch";
import { fetchPublicUrl, parsePublicHttpUrl } from "@/lib/cameras/ssrf";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

const MAX_BYTES = 4_000_000;

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

function sniffImageType(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    buf.length >= 6 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46
  ) {
    return "image/gif";
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export async function GET(req: NextRequest) {
  const rl = rateLimit(`cameras-snapshot:${clientKey(req)}`, 180, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const raw = new URL(req.url).searchParams.get("url") || "";
  const parsed = parsePublicHttpUrl(raw);
  if (!parsed) {
    return NextResponse.json({ error: "invalid_url" }, { status: 400 });
  }

  try {
    const res = await fetchPublicUrl(raw, {
      timeoutMs: 6_000,
      headers: {
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        "User-Agent": CAMERA_USER_AGENT,
        Referer: `${parsed.origin}/`,
      },
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: "upstream_unavailable" },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 24 || buf.length > MAX_BYTES) {
      return NextResponse.json(
        { error: "invalid_image" },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }
    const sniffed = sniffImageType(buf);
    const headerType = (res.headers.get("content-type") || "").toLowerCase();
    const contentType = sniffed || (headerType.startsWith("image/") ? headerType : null);
    if (!contentType) {
      return NextResponse.json(
        { error: "not_an_image" },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (
      message === "invalid_url" ||
      message === "forbidden_host" ||
      message === "unresolved_host"
    ) {
      return NextResponse.json({ error: "forbidden_host" }, { status: 400 });
    }
    console.error("[api/cameras/snapshot]", e);
    return NextResponse.json(
      { error: "snapshot_failed" },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
