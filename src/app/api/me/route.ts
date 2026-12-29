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

export async function GET() {
  const { deviceId, minted } = resolveDeviceId();
  const access = getSessionFromCookies();

  if (access.session?.customerId) {
    linkCustomerToDevice(deviceId, access.session.customerId);
  }

  const growth = publicGrowthState(deviceId);
  const grantExpiresAt = growth.grantExpiresAt;
  const subscribed = access.stripeSubscribed || growth.grantActive;
  const identity = resolveReporterIdentity({ deviceId, minted });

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
    earlyReporterRemaining: growth.earlyReporterRemaining ?? earlyReporterRemaining(),
    earlyReporterCap: EARLY_REPORTER_CAP,
    firstPingAt: growth.firstPingAt,
    trustedReporter: isTrustedReporter(identity.reporterId),
  });

  attachDeviceCookie(res, deviceId, minted);
  attachReporterCookie(res, identity);
  return res;
}
