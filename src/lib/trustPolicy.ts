import {
  HARD_EXPIRE_MS,
  SOFT_EXPIRE_MS,
  type Ping,
} from "./types";

/** Neutral starting score for every reporter. */
export const TRUST_NEUTRAL = 50;
export const TRUST_MIN = 0;
export const TRUST_MAX = 100;

export const TRUST_HIGH_MIN = 70;
export const TRUST_LOW_MAX = 34;

export const TRUST_DELTA_STILL = 4;
export const TRUST_DELTA_GONE = -8;
export const TRUST_DELTA_NO_CONFIRM = -3;
export const TRUST_DELTA_FLAG = -5;

export type TrustTier = "low" | "neutral" | "high";

export interface TrustExpiry {
  softMs: number;
  hardMs: number;
}

const HIGH_EXPIRY: TrustExpiry = {
  softMs: 60 * 60 * 1000,
  hardMs: 3 * 60 * 60 * 1000,
};

const LOW_EXPIRY: TrustExpiry = {
  softMs: 20 * 60 * 1000,
  hardMs: 45 * 60 * 1000,
};

const NEUTRAL_EXPIRY: TrustExpiry = {
  softMs: SOFT_EXPIRE_MS,
  hardMs: HARD_EXPIRE_MS,
};

export function clampTrust(score: number): number {
  if (!Number.isFinite(score)) return TRUST_NEUTRAL;
  return Math.max(TRUST_MIN, Math.min(TRUST_MAX, Math.round(score)));
}

export function trustTierFromScore(score: number): TrustTier {
  const value = clampTrust(score);
  if (value >= TRUST_HIGH_MIN) return "high";
  if (value <= TRUST_LOW_MAX) return "low";
  return "neutral";
}

export function isTrustTier(value: unknown): value is TrustTier {
  return value === "low" || value === "neutral" || value === "high";
}

export function expiryForTier(tier: TrustTier | undefined): TrustExpiry {
  if (tier === "high") return HIGH_EXPIRY;
  if (tier === "low") return LOW_EXPIRY;
  return NEUTRAL_EXPIRY;
}

export function pingTrustTier(ping: { trustTier?: TrustTier }): TrustTier {
  return isTrustTier(ping.trustTier) ? ping.trustTier : "neutral";
}

export function pingHardExpireMs(ping: { trustTier?: TrustTier }): number {
  return expiryForTier(pingTrustTier(ping)).hardMs;
}

export function isPingHardExpired(
  ping: { createdAt: string; freshAt?: string; trustTier?: TrustTier },
  now = Date.now()
): boolean {
  const stamp = ping.freshAt || ping.createdAt;
  return now - new Date(stamp).getTime() >= pingHardExpireMs(ping);
}

/** Low-trust reports stay off Pro proximity alerts until someone confirms. */
export function pingAlertReady(ping: {
  trustTier?: TrustTier;
  confirmations?: number;
  alertReady?: boolean;
}): boolean {
  if (typeof ping.alertReady === "boolean") return ping.alertReady;
  if (pingTrustTier(ping) !== "low") return true;
  return (ping.confirmations || 0) >= 1;
}

export function pingOpacityForTrust(
  ping: Pick<Ping, "createdAt" | "freshAt" | "trustTier">,
  now = Date.now()
): number {
  const stamp = ping.freshAt || ping.createdAt;
  const age = now - new Date(stamp).getTime();
  const { softMs, hardMs } = expiryForTier(pingTrustTier(ping));
  if (age >= hardMs) return 0;
  if (age <= 0) return 1;
  if (age >= softMs) {
    const t = (age - softMs) / Math.max(1, hardMs - softMs);
    return Math.max(0.15, 0.35 * (1 - t));
  }
  return Math.max(0.35, 1 - (age / softMs) * 0.65);
}
