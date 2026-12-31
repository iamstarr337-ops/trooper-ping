import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { attachDeviceCookie, resolveDeviceId } from "@/lib/device";
import { ensureGrowthUser, markPhoneVerified } from "@/lib/growth";
import { hashPhone, normalizePhone } from "@/lib/phone";
import { claimPhoneHash, phoneHashAlreadyUsed } from "@/lib/phoneStore";
import { getSmsVerifier, phoneVerificationAvailable } from "@/lib/sms";
import { settleInviteReward } from "@/lib/inviteRewards";

export async function POST(req: NextRequest) {
  if (!phoneVerificationAvailable()) {
    return NextResponse.json(
      {
        error: "sms_unavailable",
        message: "Phone verification is not available yet.",
      },
      { status: 503 }
    );
  }

  const ip = clientIp(req);
  const ipLimit = rateLimit(`sms-verify-ip:${ip}`, 20, 60 * 60_000);
  if (!ipLimit.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: ipLimit.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const payload = body as { phone?: unknown; code?: unknown } | null;
  const phone = normalizePhone(payload?.phone);
  const code =
    typeof payload?.code === "string" ? payload.code.trim().slice(0, 12) : "";
  if (!phone || !/^\d{4,10}$/.test(code)) {
    return NextResponse.json(
      { error: "invalid_code", message: "Enter the phone number and code." },
      { status: 400 }
    );
  }

  const { deviceId, minted } = resolveDeviceId();
  await ensureGrowthUser(deviceId);
  const phoneHash = hashPhone(phone);

  if (await phoneHashAlreadyUsed(phoneHash, deviceId)) {
    const res = NextResponse.json(
      {
        error: "phone_already_used",
        message: "This phone number was already used for an invite reward.",
      },
      { status: 409 }
    );
    attachDeviceCookie(res, deviceId, minted);
    return res;
  }

  const verifier = getSmsVerifier();
  if (!verifier) {
    return NextResponse.json(
      { error: "sms_unavailable" },
      { status: 503 }
    );
  }

  const checked = await verifier.checkCode(phone, code);
  if (!checked.ok || !checked.approved) {
    const res = NextResponse.json(
      { error: "invalid_code", message: "That code did not match. Try again." },
      { status: 400 }
    );
    attachDeviceCookie(res, deviceId, minted);
    return res;
  }

  const claimed = await claimPhoneHash(phoneHash, deviceId);
  if (!claimed.ok) {
    const res = NextResponse.json(
      {
        error: "phone_already_used",
        message: "This phone number was already used for an invite reward.",
      },
      { status: 409 }
    );
    attachDeviceCookie(res, deviceId, minted);
    return res;
  }

  await markPhoneVerified(deviceId, phoneHash);
  const reward = await settleInviteReward(deviceId);

  const res = NextResponse.json({
    ok: true,
    phoneVerified: true,
    inviteRewardGranted: reward.granted,
    inviteRewardApplied: reward.applied,
  });
  attachDeviceCookie(res, deviceId, minted);
  return res;
}
