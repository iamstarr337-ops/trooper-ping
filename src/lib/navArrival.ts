/** Arrival and saved-trip restore rules for turn-by-turn navigation. */

import { metersBetween } from "@/lib/gpsSpeed";

/** Straight-line distance that counts as arrived. */
export const AUTO_ARRIVE_RADIUS_M = 40;
/** Wider radius used with final-step / remaining-distance checks. */
export const AUTO_ARRIVE_NEAR_RADIUS_M = 60;
/** Remaining route length that supports the wider arrival radius. */
export const AUTO_ARRIVE_REMAINING_M = 50;
/** Two in-radius GPS fixes are required so a single jittery point cannot end the trip. */
export const ARRIVE_CONFIRM_FIXES = 2;
/** On reopen, a saved trip this close to the destination is treated as finished. */
export const RESTORE_NEAR_DEST_M = 150;
/** Saved trips older than this are not restored. */
export const TRIP_RESTORE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** How long restore waits for the first GPS fix before using the age check alone. */
export const RESTORE_LOCATION_WAIT_MS = 5000;
/** Keep the arrived banner on screen this long, then clear nav unless Done was tapped. */
export const ARRIVED_HOLD_MS = 5000;
/** Saved remaining distance under this is treated as a finished trip. */
export const RESTORE_REMAINING_M = 50;

export interface ArrivalFix {
  destMeters: number;
  remainingMeters: number;
  pastFinalStep: boolean;
}

export interface AutoArriveInput extends ArrivalFix {
  consecutiveInside: number;
}

export interface RestoreTripInput {
  savedAt: number;
  lastActiveAt?: number;
  ended?: boolean;
  arrived?: boolean;
  destination: { lat: number; lng: number };
  remainingMeters?: number | null;
  nowMs?: number;
  currentPos?: { lat: number; lng: number } | null;
}

export function tripLastActiveAt(trip: {
  savedAt: number;
  lastActiveAt?: number;
}): number {
  const savedAt = Number.isFinite(trip.savedAt) ? trip.savedAt : 0;
  const lastActiveAt = Number.isFinite(trip.lastActiveAt)
    ? (trip.lastActiveAt as number)
    : 0;
  return Math.max(savedAt, lastActiveAt);
}

export function isInsideArrivalRadius(fix: ArrivalFix): boolean {
  if (!Number.isFinite(fix.destMeters) || fix.destMeters < 0) return false;
  if (fix.destMeters <= AUTO_ARRIVE_RADIUS_M) return true;
  if (fix.destMeters > AUTO_ARRIVE_NEAR_RADIUS_M) return false;
  return (
    fix.pastFinalStep ||
    (Number.isFinite(fix.remainingMeters) &&
      fix.remainingMeters < AUTO_ARRIVE_REMAINING_M)
  );
}

export function shouldAutoArrive(input: AutoArriveInput): boolean {
  if (input.consecutiveInside < ARRIVE_CONFIRM_FIXES) return false;
  return isInsideArrivalRadius(input);
}

export function shouldRestoreTrip(trip: RestoreTripInput): boolean {
  if (trip.ended || trip.arrived) return false;
  if (
    trip.remainingMeters != null &&
    Number.isFinite(trip.remainingMeters) &&
    trip.remainingMeters < RESTORE_REMAINING_M
  ) {
    return false;
  }
  const nowMs = trip.nowMs ?? Date.now();
  if (nowMs - tripLastActiveAt(trip) > TRIP_RESTORE_MAX_AGE_MS) return false;
  if (!trip.currentPos) return true;
  const destMeters = metersBetween(
    trip.currentPos.lat,
    trip.currentPos.lng,
    trip.destination.lat,
    trip.destination.lng
  );
  if (destMeters < RESTORE_REMAINING_M) return false;
  return destMeters > RESTORE_NEAR_DEST_M;
}

export async function waitForLocation<T>(
  read: () => T | null,
  timeoutMs = RESTORE_LOCATION_WAIT_MS,
  intervalMs = 150
): Promise<T | null> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return read();
}
