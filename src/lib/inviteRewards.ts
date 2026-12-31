import { getStripe, stripeConfigured } from "./stripe";
import { getByCustomerId, isActiveStatus } from "./subscribers";
import {
  INVITE_REWARD_DAYS,
  addPendingInviteDays,
  getGrowthUser,
  inviteRewardDaysRemaining,
  inviteeReadyForReward,
  markInviteRewardSettled,
  recordInviteRewardGrant,
} from "./growth";
import { phoneVerificationAvailable } from "./sms";

const DAY_SEC = 24 * 60 * 60;
const PRO_CENTS = 599;

export interface InviteRewardResult {
  granted: boolean;
  queued: boolean;
  pendingDays: number;
  applied: "trial_extended" | "credit" | "pending" | "none";
}

function rewardCreditCents(days: number): number {
  return Math.max(1, Math.round((PRO_CENTS * days) / 30));
}

async function applyToStripeCustomer(
  customerId: string,
  days: number
): Promise<"trial_extended" | "credit" | null> {
  if (!stripeConfigured() || days <= 0) return null;
  const stripe = getStripe();
  const stored = await getByCustomerId(customerId);
  let subscriptionId = stored?.subscriptionId;
  if (!subscriptionId) {
    const listed = await stripe.subscriptions.list({
      customer: customerId,
      status: "all",
      limit: 5,
    });
    const live = listed.data.find((sub) => isActiveStatus(sub.status));
    subscriptionId = live?.id;
  }
  if (!subscriptionId) return null;

  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  if (sub.status === "trialing" && sub.trial_end) {
    const now = Math.floor(Date.now() / 1000);
    const remaining = Math.max(0, sub.trial_end - now);
    const capRemaining = Math.max(0, 90 * DAY_SEC - remaining);
    const add = Math.min(days * DAY_SEC, capRemaining);
    if (add <= 0) return "trial_extended";
    await stripe.subscriptions.update(sub.id, {
      trial_end: sub.trial_end + add,
    });
    return "trial_extended";
  }
  if (sub.status === "active" || sub.status === "trialing") {
    await stripe.customers.createBalanceTransaction(customerId, {
      amount: -rewardCreditCents(days),
      currency: "usd",
      description: `TrooperPing invite reward: ${days} days of Pro`,
    });
    return "credit";
  }
  return null;
}

export async function settleInviteReward(
  inviteeDeviceId: string
): Promise<InviteRewardResult> {
  const ready = await inviteeReadyForReward(inviteeDeviceId);
  if (!ready.ready || !ready.inviterId) {
    const user = await getGrowthUser(inviteeDeviceId);
    return {
      granted: false,
      queued: Boolean(user?.inviteRewardPending),
      pendingDays: 0,
      applied: "none",
    };
  }

  if (!phoneVerificationAvailable()) {
    return {
      granted: false,
      queued: true,
      pendingDays: 0,
      applied: "none",
    };
  }

  const inviter = await getGrowthUser(ready.inviterId);
  if (!inviter) {
    return { granted: false, queued: false, pendingDays: 0, applied: "none" };
  }

  const days = Math.min(
    INVITE_REWARD_DAYS,
    await inviteRewardDaysRemaining(inviter.deviceId)
  );
  await markInviteRewardSettled(inviteeDeviceId);
  if (days <= 0) {
    return { granted: false, queued: false, pendingDays: 0, applied: "none" };
  }

  if (inviter.customerId) {
    try {
      const applied = await applyToStripeCustomer(inviter.customerId, days);
      if (applied) {
        await recordInviteRewardGrant(inviter.deviceId, inviteeDeviceId, days);
        return {
          granted: true,
          queued: false,
          pendingDays: 0,
          applied,
        };
      }
    } catch (err) {
      console.error("[invite-reward] stripe", err);
    }
  }

  const pendingDays = await addPendingInviteDays(inviter.deviceId, days);
  return {
    granted: pendingDays > 0,
    queued: false,
    pendingDays,
    applied: pendingDays > 0 ? "pending" : "none",
  };
}
