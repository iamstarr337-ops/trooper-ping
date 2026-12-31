import { randomUUID } from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveDeviceId } from "./device";
import { getSessionFromCookies } from "./session";

export const REPORTER_COOKIE = "tp_reporter";
const MAX_AGE_SEC = 60 * 60 * 24 * 365;

export interface ReporterIdentity {
  /** Stable server-side key. Never sent to other drivers. */
  reporterId: string;
  /** Cookie value to persist for Lite / anonymous reporters. */
  cookieId: string;
  setCookie: boolean;
  deviceId: string;
  deviceMinted: boolean;
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: MAX_AGE_SEC,
  };
}

function readCookieId(): string | null {
  const value = cookies().get(REPORTER_COOKIE)?.value;
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Resolve a reporter key without exposing it on public ping payloads.
 * Stripe Pro keys off the customer id. Complimentary grants and Lite use
 * the invite/growth device cookie so trust follows the same person.
 */
export async function resolveReporterIdentity(device?: {
  deviceId: string;
  minted: boolean;
}): Promise<ReporterIdentity> {
  const existing = readCookieId();
  const cookieId = existing || randomUUID();
  const { deviceId, minted } = device ?? resolveDeviceId();
  const access = await getSessionFromCookies();

  if (access.stripeSubscribed && access.session?.customerId) {
    return {
      reporterId: `sub:${access.session.customerId}`,
      cookieId,
      setCookie: !existing,
      deviceId,
      deviceMinted: minted,
    };
  }

  return {
    reporterId: `device:${deviceId}`,
    cookieId,
    setCookie: !existing,
    deviceId,
    deviceMinted: minted,
  };
}

export function attachReporterCookie(
  res: NextResponse,
  identity: ReporterIdentity
): NextResponse {
  if (identity.setCookie) {
    res.cookies.set(REPORTER_COOKIE, identity.cookieId, cookieOptions());
  }
  return res;
}

/** True when this voter is the same person who dropped the ping. */
export function voterOwnsPing(
  reporterId: string | undefined,
  voterId: string
): boolean {
  if (!reporterId || !voterId) return false;
  if (reporterId === voterId) return true;
  if (reporterId === `sub:${voterId}`) return true;
  if (reporterId === `device:${voterId}`) return true;
  return false;
}
