import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/session";
import { attachDeviceCookie, resolveDeviceId } from "@/lib/device";
import {
  earlyReporterRemaining,
  linkCustomerToDevice,
  publicGrowthState,
  EARLY_REPORTER_CAP,
} from "@/lib/growth";
import { appUrl } from "@/lib/stripe";
import {
  attachReporterCookie,
  resolveReporterIdentity,
} from "@/lib/reporter";
import { isTrustedReporter } from "@/lib/trustStore";
import { phoneVerificationAvailable } from "@/lib/sms";
import { trialOfferForCheckout } from "@/lib/trialCheckout";

export async function GET() {
  const { deviceId, minted } = resolveDeviceId();
  const access = await getSessionFromCookies();

  if (access.session?.customerId) {
    await linkCustomerToDevice(deviceId, access.session.customerId);
  }

  const growth = await publicGrowthState(deviceId);
  const grantExpiresAt = growth.grantExpiresAt;
  const subscribed = access.stripeSubscribed || growth.grantActive;
  const identity = await resolveReporterIdentity({ deviceId, minted });
  const smsAvailable = phoneVerificationAvailable();
  const offer = await trialOfferForCheckout({
    deviceId,
    customerId: access.session?.customerId,
    email: access.session?.email,
  });
  const inviteVerificationNeeded = Boolean(
    smsAvailable &&
      growth.referred &&
      growth.firstPingAt &&
      !growth.phoneVerified &&
      growth.inviteRewardPending
  );

  const res = NextResponse.json({
    subscribed,
    stripeSubscribed: access.stripeSubscribed,
    customerId: access.session?.customerId ?? null,
    email: access.session?.email ?? null,
    status: access.session?.status ?? "none",
    grantExpiresAt,
    grantActive: growth.grantActive,
    inviteCode: growth.inviteCode,
    inviteUrl: `${appUrl()}/?ref=${growth.inviteCode}`,
    earlyReporterRemaining: growth.earlyReporterRemaining ?? (await earlyReporterRemaining()),
    earlyReporterCap: EARLY_REPORTER_CAP,
    firstPingAt: growth.firstPingAt,
    trustedReporter: await isTrustedReporter(identity.reporterId),
    phoneVerified: growth.phoneVerified,
    phoneVerificationAvailable: smsAvailable,
    inviteVerificationNeeded,
    inviteRewardPending: growth.inviteRewardPending,
    pendingInviteDays: growth.pendingInviteDays,
    trialDays: offer.trialDays,
    trialAlreadyUsed: offer.trialAlreadyUsed,
    earlyReporterTrial: offer.earlyReporter,
  });

  attachDeviceCookie(res, deviceId, minted);
  attachReporterCookie(res, identity);
  return res;
}
