import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { attachDeviceCookie, resolveDeviceId } from "@/lib/device";
import { ensureGrowthUser } from "@/lib/growth";
import { hashPhone, normalizePhone } from "@/lib/phone";
import { phoneHashAlreadyUsed } from "@/lib/phoneStore";
import { getSmsVerifier, phoneVerificationAvailable } from "@/lib/sms";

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
  const ipLimit = rateLimit(`sms-ip:${ip}`, 5, 60 * 60_000);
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

  const phone = normalizePhone((body as { phone?: unknown } | null)?.phone);
  if (!phone) {
    return NextResponse.json(
      { error: "invalid_phone", message: "Enter a valid mobile number." },
      { status: 400 }
    );
  }

  const phoneHash = hashPhone(phone);
  const phoneLimit = rateLimit(`sms-phone:${phoneHash}`, 3, 60 * 60_000);
  if (!phoneLimit.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: phoneLimit.retryAfterSec },
      {
        status: 429,
        headers: { "Retry-After": String(phoneLimit.retryAfterSec) },
      }
    );
  }

  const { deviceId, minted } = resolveDeviceId();
  await ensureGrowthUser(deviceId);
  const deviceLimit = rateLimit(`sms-device:${deviceId}`, 5, 60 * 60_000);
  if (!deviceLimit.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: deviceLimit.retryAfterSec },
      {
        status: 429,
        headers: { "Retry-After": String(deviceLimit.retryAfterSec) },
      }
    );
  }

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
      { error: "sms_unavailable", message: "Phone verification is not available yet." },
      { status: 503 }
    );
  }

  const sent = await verifier.sendCode(phone);
  const res = NextResponse.json(
    sent.ok
      ? { ok: true }
      : { error: sent.error || "sms_send_failed", message: "Could not send the code." },
    { status: sent.ok ? 200 : 502 }
  );
  attachDeviceCookie(res, deviceId, minted);
  return res;
}
