import { randomUUID } from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const DEVICE_COOKIE = "tp_device";
export const REF_COOKIE = "tp_ref";

const DEVICE_MAX_AGE_SEC = 60 * 60 * 24 * 400;
const REF_MAX_AGE_SEC = 60 * 60 * 24 * 90;

const DEVICE_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && DEVICE_ID_RE.test(value);
}

export function newDeviceId(): string {
  return randomUUID();
}

function cookieBase() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  };
}

export function deviceCookieOptions() {
  return { ...cookieBase(), maxAge: DEVICE_MAX_AGE_SEC };
}

export function refCookieOptions() {
  return { ...cookieBase(), maxAge: REF_MAX_AGE_SEC };
}

export function readDeviceIdFromCookies(): string | null {
  const value = cookies().get(DEVICE_COOKIE)?.value;
  return isDeviceId(value) ? value : null;
}

export function readRefFromCookies(): string | null {
  const value = cookies().get(REF_COOKIE)?.value;
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, 16);
  return trimmed || null;
}

export function setDeviceCookie(res: NextResponse, deviceId: string): void {
  res.cookies.set(DEVICE_COOKIE, deviceId, deviceCookieOptions());
}

export function setRefCookie(res: NextResponse, code: string): void {
  res.cookies.set(REF_COOKIE, code, refCookieOptions());
}

/** Reuse a valid device cookie or mint a new id. */
export function resolveDeviceId(): { deviceId: string; minted: boolean } {
  const existing = readDeviceIdFromCookies();
  if (existing) return { deviceId: existing, minted: false };
  return { deviceId: newDeviceId(), minted: true };
}

export function attachDeviceCookie(
  res: NextResponse,
  deviceId: string,
  minted: boolean
): void {
  if (minted || readDeviceIdFromCookies() !== deviceId) {
    setDeviceCookie(res, deviceId);
  }
}
