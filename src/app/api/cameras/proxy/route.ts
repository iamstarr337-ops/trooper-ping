import { NextRequest, NextResponse } from "next/server";
import { isAllowedProxyUrl } from "@/lib/cameras";
import { fetchWithTimeout } from "@/lib/cameras/fetch";
import { rateLimit } from "@/lib/rateLimit";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function GET(req: NextRequest) {
  const rl = rateLimit(`cameras-proxy:${clientKey(req)}`, 120, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const raw = new URL(req.url).searchParams.get("url") || "";
  const allowed = isAllowedProxyUrl(raw);
  if (!allowed) {
    return NextResponse.json({ error: "forbidden_host" }, { status: 400 });
  }

  try {
    const res = await fetchWithTimeout(allowed.toString(), {
      headers: { Accept: "image/*,*/*" },
      redirect: "follow",
    });
    const finalUrl = res.url || allowed.toString();
    if (!isAllowedProxyUrl(finalUrl)) {
      return NextResponse.json({ error: "forbidden_redirect" }, { status: 400 });
    }
    if (!res.ok) {
      return NextResponse.json(
        { error: "upstream_unavailable" },
        { status: 502 }
      );
    }
    const contentType = res.headers.get("content-type") || "image/jpeg";
    if (!contentType.toLowerCase().startsWith("image/")) {
      return NextResponse.json({ error: "not_an_image" }, { status: 502 });
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 4_000_000) {
      return NextResponse.json({ error: "image_too_large" }, { status: 502 });
    }
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=30, s-maxage=30",
      },
    });
  } catch (e) {
    console.error("[api/cameras/proxy]", e);
    return NextResponse.json({ error: "proxy_failed" }, { status: 502 });
  }
}
