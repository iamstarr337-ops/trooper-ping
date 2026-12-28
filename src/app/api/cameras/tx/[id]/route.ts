import { NextRequest, NextResponse } from "next/server";
import { fetchTexasSnapshotJpeg, parseTxSnapshotId } from "@/lib/cameras";
import { rateLimit } from "@/lib/rateLimit";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const rl = rateLimit(`cameras-tx:${clientKey(req)}`, 120, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const parsed = parseTxSnapshotId(params.id || "");
  if (!parsed) {
    return NextResponse.json({ error: "invalid_camera" }, { status: 400 });
  }

  try {
    const jpeg = await fetchTexasSnapshotJpeg(parsed.district, parsed.icdId);
    if (jpeg.length < 24 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
      return NextResponse.json({ error: "invalid_jpeg" }, { status: 502 });
    }
    return new NextResponse(new Uint8Array(jpeg), {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=20, s-maxage=20",
      },
    });
  } catch (e) {
    console.error("[api/cameras/tx]", e);
    return NextResponse.json(
      { error: "snapshot_unavailable" },
      { status: 502 }
    );
  }
}
