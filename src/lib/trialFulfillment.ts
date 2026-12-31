import Stripe from "stripe";
import { getStripe } from "./stripe";
import {
  isActiveStatus,
  SubStatus,
  upsertSubscriber,
} from "./subscribers";
import {
  claimEarlyReporterSlot,
  consumePendingInviteDaysFor,
  EARLY_REPORTER_DAYS,
  getDeviceIdForCustomer,
  linkCustomerToDevice,
  markTrialClaimed,
  releaseEarlyReporterSlot,
} from "./growth";
import {
  emailAlreadyUsedTrial,
  emailTrialRecord,
  fingerprintAlreadyUsedTrial,
  fingerprintTrialRecord,
  checkoutAlreadyConsumed,
  markCheckoutConsumed,
  recordTrialUse,
} from "./trialStore";
import { TRIAL_ALREADY_USED_MESSAGE } from "./trialCheckout";

export interface FulfillResult {
  customerId: string;
  email?: string;
  status: SubStatus;
  subscriptionId?: string;
  priceId?: string;
  subscribed: boolean;
  trialAlreadyUsed: boolean;
  message: string | null;
  trialRevoked: boolean;
}

function customerIdOf(
  value: string | Stripe.Customer | Stripe.DeletedCustomer | null | undefined
): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if ("deleted" in value && value.deleted) return null;
  return value.id;
}

async function paymentMethodFrom(
  stripe: Stripe,
  value: string | Stripe.PaymentMethod | null | undefined
): Promise<Stripe.PaymentMethod | null> {
  if (!value) return null;
  if (typeof value !== "string") return value;
  try {
    return await stripe.paymentMethods.retrieve(value);
  } catch {
    return null;
  }
}

export async function cardFingerprintForSubscription(
  stripe: Stripe,
  subscription: Stripe.Subscription,
  customerId: string
): Promise<string | null> {
  const fromSub = await paymentMethodFrom(
    stripe,
    subscription.default_payment_method
  );
  const subPrint =
    fromSub?.card?.fingerprint ||
    fromSub?.us_bank_account?.fingerprint ||
    null;
  if (subPrint) return subPrint;

  try {
    const customer = await stripe.customers.retrieve(customerId);
    if (!customer.deleted) {
      const fromCustomer = await paymentMethodFrom(
        stripe,
        customer.invoice_settings?.default_payment_method
      );
      const customerPrint =
        fromCustomer?.card?.fingerprint ||
        fromCustomer?.us_bank_account?.fingerprint ||
        null;
      if (customerPrint) return customerPrint;
    }
  } catch {
    /* fall through */
  }

  try {
    const methods = await stripe.paymentMethods.list({
      customer: customerId,
      type: "card",
      limit: 3,
    });
    for (const method of methods.data) {
      if (method.card?.fingerprint) return method.card.fingerprint;
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function loadSubscription(
  stripe: Stripe,
  session: Stripe.Checkout.Session
): Promise<Stripe.Subscription | null> {
  const sub = session.subscription;
  if (!sub) return null;
  if (typeof sub !== "string") {
    if (sub.default_payment_method) return sub;
    return stripe.subscriptions.retrieve(sub.id, {
      expand: ["default_payment_method"],
    });
  }
  return stripe.subscriptions.retrieve(sub, {
    expand: ["default_payment_method"],
  });
}

async function revokeRepeatTrial(
  stripe: Stripe,
  subscription: Stripe.Subscription
): Promise<Stripe.Subscription> {
  if (subscription.status !== "trialing") return subscription;
  try {
    return await stripe.subscriptions.update(subscription.id, {
      trial_end: "now",
    });
  } catch (err) {
    console.error("[trial] end failed, canceling", err);
    try {
      return await stripe.subscriptions.cancel(subscription.id);
    } catch (cancelErr) {
      console.error("[trial] cancel failed", cancelErr);
      return subscription;
    }
  }
}

export async function fulfillCheckoutSession(opts: {
  session: Stripe.Checkout.Session;
  deviceId?: string | null;
}): Promise<FulfillResult> {
  const stripe = getStripe();
  const session = opts.session;
  const customerId = customerIdOf(session.customer);
  if (!customerId) {
    throw new Error("no_customer");
  }

  const email =
    session.customer_details?.email || session.customer_email || undefined;
  const deviceId =
    opts.deviceId ||
    session.metadata?.deviceId ||
    (await getDeviceIdForCustomer(customerId));

  if (deviceId) {
    await linkCustomerToDevice(deviceId, customerId);
  }

  let subscription = await loadSubscription(stripe, session);
  let status: SubStatus = "none";
  let subscriptionId: string | undefined;
  let priceIdVal: string | undefined;
  let trialAlreadyUsed = false;
  let trialRevoked = false;

  if (subscription) {
    subscriptionId = subscription.id;
    priceIdVal = subscription.items?.data?.[0]?.price?.id;
    const fingerprint = await cardFingerprintForSubscription(
      stripe,
      subscription,
      customerId
    );
    const repeatFingerprint = await fingerprintAlreadyUsedTrial(
      fingerprint,
      customerId
    );
    const repeatEmail = await emailAlreadyUsedTrial(email, customerId);
    const priorFingerprint = await fingerprintTrialRecord(fingerprint);
    const priorEmail = await emailTrialRecord(email);
    const priorRevoked = Boolean(
      (priorFingerprint?.customerId === customerId && priorFingerprint.revoked) ||
        (priorEmail?.customerId === customerId && priorEmail.revoked)
    );
    const offeredTrial =
      subscription.status === "trialing" ||
      Number(session.metadata?.trialDays || 0) > 0;

    if (priorRevoked) {
      trialAlreadyUsed = true;
      trialRevoked = true;
      if (subscription.status === "trialing") {
        subscription = await revokeRepeatTrial(stripe, subscription);
      }
    } else if (
      subscription.status === "trialing" &&
      (repeatFingerprint || repeatEmail)
    ) {
      subscription = await revokeRepeatTrial(stripe, subscription);
      trialAlreadyUsed = true;
      trialRevoked = true;
      await recordTrialUse({
        customerId,
        email,
        fingerprint,
        subscriptionId: subscription.id,
        revoked: true,
      });
      if (session.metadata?.earlyReporter === "1") {
        await releaseEarlyReporterSlot({ deviceId, customerId });
      }
    } else {
      await recordTrialUse({
        customerId,
        email,
        fingerprint,
        subscriptionId: subscription.id,
      });
      if (
        session.id &&
        !(await checkoutAlreadyConsumed(session.id)) &&
        offeredTrial &&
        deviceId
      ) {
        await markTrialClaimed(deviceId);
      }
      if (
        session.id &&
        !(await checkoutAlreadyConsumed(session.id)) &&
        session.metadata?.earlyReporter === "1" &&
        subscription.status === "trialing"
      ) {
        const claimed = await claimEarlyReporterSlot({ deviceId, customerId });
        if (!claimed.claimed) {
          const now = Math.floor(Date.now() / 1000);
          const seven = now + 7 * 24 * 60 * 60;
          if ((subscription.trial_end || 0) > seven + 60) {
            subscription = await stripe.subscriptions.update(subscription.id, {
              trial_end: seven,
            });
          }
        }
      }
    }

    if (!trialRevoked && session.id && !(await checkoutAlreadyConsumed(session.id))) {
      const pendingDays = await consumePendingInviteDaysFor({
        deviceId,
        customerId,
      });
      await markCheckoutConsumed(session.id, customerId);
      const checkoutTrialDays = Number(session.metadata?.trialDays || "0");
      if (pendingDays > 0 && checkoutTrialDays <= 0) {
        try {
          await stripe.customers.createBalanceTransaction(customerId, {
            amount: -Math.max(1, Math.round((599 * pendingDays) / 30)),
            currency: "usd",
            description: `TrooperPing invite reward: ${pendingDays} days of Pro`,
          });
        } catch (err) {
          console.error("[trial] pending invite credit", err);
        }
      }
    }

    status = (subscription.status as SubStatus) || "none";
  } else if (session.payment_status === "paid") {
    status = "active";
  }

  await upsertSubscriber({
    customerId,
    email,
    subscriptionId,
    status,
    priceId: priceIdVal,
    updatedAt: new Date().toISOString(),
  });

  const subscribed = isActiveStatus(status);
  return {
    customerId,
    email,
    status,
    subscriptionId,
    priceId: priceIdVal,
    subscribed,
    trialAlreadyUsed,
    trialRevoked,
    message: trialAlreadyUsed ? TRIAL_ALREADY_USED_MESSAGE : null,
  };
}

export async function fulfillSubscriptionCreated(
  subscription: Stripe.Subscription
): Promise<void> {
  const stripe = getStripe();
  const customerId = customerIdOf(subscription.customer);
  if (!customerId) return;
  const expanded =
    typeof subscription.default_payment_method === "object" &&
    subscription.default_payment_method
      ? subscription
      : await stripe.subscriptions.retrieve(subscription.id, {
          expand: ["default_payment_method"],
        });

  let email: string | undefined;
  try {
    const customer = await stripe.customers.retrieve(customerId);
    if (!customer.deleted) email = customer.email || undefined;
  } catch {
    /* optional */
  }

  const fingerprint = await cardFingerprintForSubscription(
    stripe,
    expanded,
    customerId
  );
  const offeredTrial = expanded.status === "trialing";
  const priorFingerprint = await fingerprintTrialRecord(fingerprint);
  const priorEmail = await emailTrialRecord(email);
  const priorRevoked = Boolean(
    priorFingerprint?.customerId === customerId && priorFingerprint.revoked
  ) || Boolean(
    priorEmail?.customerId === customerId && priorEmail.revoked
  );
  if (!offeredTrial) {
    if ((fingerprint || email) && !priorRevoked) {
      await recordTrialUse({
        customerId,
        email,
        fingerprint,
        subscriptionId: expanded.id,
      });
    }
    await upsertSubscriber({
      customerId,
      email,
      subscriptionId: expanded.id,
      status: expanded.status as SubStatus,
      priceId: expanded.items?.data?.[0]?.price?.id,
      updatedAt: new Date().toISOString(),
    });
    return;
  }

  const repeat =
    priorRevoked ||
    (await fingerprintAlreadyUsedTrial(fingerprint, customerId)) ||
    (await emailAlreadyUsedTrial(email, customerId));
  let next = expanded;
  if (repeat) {
    next = await revokeRepeatTrial(stripe, expanded);
    await recordTrialUse({
      customerId,
      email,
      fingerprint,
      subscriptionId: expanded.id,
      revoked: true,
    });
  } else if (fingerprint) {
    await recordTrialUse({
      customerId,
      email,
      fingerprint,
      subscriptionId: expanded.id,
    });
  } else if (email) {
    await recordTrialUse({
      customerId,
      email,
      fingerprint,
      subscriptionId: expanded.id,
    });
  }

  await upsertSubscriber({
    customerId,
    email,
    subscriptionId: next.id,
    status: next.status as SubStatus,
    priceId: next.items?.data?.[0]?.price?.id,
    updatedAt: new Date().toISOString(),
  });
}

export { EARLY_REPORTER_DAYS };
