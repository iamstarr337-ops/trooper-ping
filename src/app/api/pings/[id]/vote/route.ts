import { NextRequest, NextResponse } from "next/server";
import { voteOnPing } from "@/lib/store";
import { rateLimit } from "@/lib/rateLimit";
import { requireSubscribed } from "@/lib/session";
import { isPingVote } from "@/lib/types";

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const gate = await requireSubscribed();
  if (!gate.ok) return gate.response;

  const rl = rateLimit(`vote:${gate.customerId}:${clientKey(req)}`, 30, 60 * 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: rl.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const id = params.id;
  if (!id || typeof id !== "string") {
    return NextResponse.json({ error: "missing_id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const vote = (body as { vote?: unknown } | null)?.vote;
  if (!isPingVote(vote)) {
    return NextResponse.json(
      { error: "vote must be still or gone" },
      { status: 400 }
    );
  }

  const result = await voteOnPing(id, vote, gate.customerId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    vote,
    duplicate: Boolean(result.duplicate),
    cleared: Boolean(result.cleared),
    confirmations: result.confirmations ?? 0,
    goneVotes: result.goneVotes ?? 0,
    freshAt: result.freshAt,
  });
}
