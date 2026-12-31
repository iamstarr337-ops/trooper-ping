import { NextRequest, NextResponse } from "next/server";
import {
  getStripe,
  stripeConfigured,
  stripeMissingKeysError,
} from "@/lib/stripe";
import { setSessionCookie } from "@/lib/session";
import { readDeviceIdFromCookies } from "@/lib/device";
import { fulfillCheckoutSession } from "@/lib/trialFulfillment";

export async function POST(req: NextRequest) {
  if (!stripeConfigured()) {
    return NextResponse.json(stripeMissingKeysError(), { status: 503 });
  }

  let sessionId: string | undefined;
  try {
    const body = await req.json();
    sessionId = typeof body.session_id === "string" ? body.session_id : undefined;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  if (!sessionId || !sessionId.startsWith("cs_")) {
    return NextResponse.json({ error: "missing_session_id" }, { status: 400 });
  }

  try {
    const stripe = getStripe();
    const cs = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["subscription", "subscription.default_payment_method"],
    });

    if (cs.mode !== "subscription") {
      return NextResponse.json({ error: "invalid_session" }, { status: 400 });
    }

    const result = await fulfillCheckoutSession({
      session: cs,
      deviceId: readDeviceIdFromCookies(),
    });

    const res = NextResponse.json({
      subscribed: result.subscribed,
      customerId: result.customerId,
      email: result.email ?? null,
      status: result.status,
      trialAlreadyUsed: result.trialAlreadyUsed,
      message: result.message,
    });

    if (result.subscribed) {
      setSessionCookie(res, {
        customerId: result.customerId,
        email: result.email,
        status: result.status,
      });
    }

    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : "complete_failed";
    console.error("[checkout/complete]", message);
    const status = message === "no_customer" ? 400 : 500;
    return NextResponse.json(
      { error: message === "no_customer" ? "no_customer" : "complete_failed", message },
      { status }
    );
  }
}
