import { NextRequest, NextResponse } from "next/server";
import {
  appUrl,
  getStripe,
  priceId,
  stripeConfigured,
  stripeMissingKeysError,
} from "@/lib/stripe";
import { attachDeviceCookie, resolveDeviceId } from "@/lib/device";
import { getSessionFromCookies } from "@/lib/session";
import { trialBillingCopy, trialOfferForCheckout } from "@/lib/trialCheckout";
import { ensureGrowthUser } from "@/lib/growth";

export async function POST(req: NextRequest) {
  if (!stripeConfigured() || !priceId()) {
    return NextResponse.json(stripeMissingKeysError(), { status: 503 });
  }

  let email: string | undefined;
  try {
    const body = await req.json().catch(() => ({}));
    if (body && typeof body.email === "string" && body.email.includes("@")) {
      email = body.email.trim().slice(0, 200);
    }
  } catch {
    /* optional body */
  }

  const { deviceId, minted } = resolveDeviceId();
  await ensureGrowthUser(deviceId);
  const access = await getSessionFromCookies();
  const knownEmail = email || access.session?.email;
  const offer = await trialOfferForCheckout({
    deviceId,
    customerId: access.session?.customerId,
    email: knownEmail,
  });

  try {
    const stripe = getStripe();
    const base = appUrl();
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId()!, quantity: 1 }],
      success_url: `${base}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/?checkout=cancel`,
      ...(access.session?.customerId
        ? { customer: access.session.customerId }
        : knownEmail
          ? { customer_email: knownEmail }
          : {}),
      allow_promotion_codes: true,
      billing_address_collection: "auto",
      payment_method_collection: "always",
      client_reference_id: deviceId,
      metadata: {
        deviceId,
        trialDays: String(offer.trialDays),
        earlyReporter: offer.earlyReporter ? "1" : "0",
        pendingInviteDays: String(offer.pendingInviteDays),
      },
      custom_text: {
        submit: { message: trialBillingCopy(offer.trialDays) },
      },
      ...(offer.trialDays > 0
        ? {
            subscription_data: {
              trial_period_days: offer.trialDays,
              trial_settings: {
                end_behavior: {
                  missing_payment_method: "cancel" as const,
                },
              },
              metadata: {
                deviceId,
                earlyReporter: offer.earlyReporter ? "1" : "0",
              },
            },
          }
        : {
            subscription_data: {
              metadata: {
                deviceId,
                earlyReporter: "0",
              },
            },
          }),
    });

    const res = NextResponse.json({
      url: session.url,
      sessionId: session.id,
      trialDays: offer.trialDays,
      trialAlreadyUsed: offer.trialAlreadyUsed,
      message: trialBillingCopy(offer.trialDays),
    });
    attachDeviceCookie(res, deviceId, minted);
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : "checkout_failed";
    console.error("[checkout]", message);
    return NextResponse.json(
      { error: "checkout_failed", message },
      { status: 500 }
    );
  }
}
