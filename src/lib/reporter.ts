import { randomUUID } from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSessionFromCookies } from "./session";

export const REPORTER_COOKIE = "tp_reporter";
const MAX_AGE_SEC = 60 * 60 * 24 * 365;

export interface ReporterIdentity {
  /** Stable server-side key. Never sent to other drivers. */
  reporterId: string;
  /** Cookie value to persist for Lite / anonymous reporters. */
  cookieId: string;
  setCookie: boolean;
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
 * Pro sessions key off the Stripe customer; Lite uses a long-lived cookie.
 */
export function resolveReporterIdentity(): ReporterIdentity {
  const existing = readCookieId();
  const cookieId = existing || randomUUID();
  const { session, subscribed } = getSessionFromCookies();
  if (subscribed && session?.customerId) {
    return {
      reporterId: `sub:${session.customerId}`,
      cookieId,
      setCookie: !existing,
    };
  }
  return {
    reporterId: `anon:${cookieId}`,
    cookieId,
    setCookie: !existing,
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
  voterCustomerId: string
): boolean {
  if (!reporterId || !voterCustomerId) return false;
  return reporterId === `sub:${voterCustomerId}`;
}
