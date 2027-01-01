import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ARRIVE_CONFIRM_FIXES,
  AUTO_ARRIVE_NEAR_RADIUS_M,
  AUTO_ARRIVE_RADIUS_M,
  AUTO_ARRIVE_REMAINING_M,
  RESTORE_NEAR_DEST_M,
  TRIP_RESTORE_MAX_AGE_MS,
  isInsideArrivalRadius,
  shouldAutoArrive,
  shouldRestoreTrip,
} from "./navArrival";

describe("shouldAutoArrive", () => {
  it("requires two consecutive in-radius fixes", () => {
    const fix = {
      destMeters: AUTO_ARRIVE_RADIUS_M - 5,
      remainingMeters: 20,
      pastFinalStep: true,
    };
    assert.equal(
      shouldAutoArrive({ ...fix, consecutiveInside: ARRIVE_CONFIRM_FIXES - 1 }),
      false
    );
    assert.equal(
      shouldAutoArrive({ ...fix, consecutiveInside: ARRIVE_CONFIRM_FIXES }),
      true
    );
  });

  it("arrives inside 40 m even before the final step", () => {
    assert.equal(
      isInsideArrivalRadius({
        destMeters: 35,
        remainingMeters: 200,
        pastFinalStep: false,
      }),
      true
    );
  });

  it("uses the 60 m radius when past the final step or remaining is under 50 m", () => {
    assert.equal(
      isInsideArrivalRadius({
        destMeters: AUTO_ARRIVE_NEAR_RADIUS_M - 1,
        remainingMeters: 80,
        pastFinalStep: true,
      }),
      true
    );
    assert.equal(
      isInsideArrivalRadius({
        destMeters: 55,
        remainingMeters: AUTO_ARRIVE_REMAINING_M - 1,
        pastFinalStep: false,
      }),
      true
    );
    assert.equal(
      isInsideArrivalRadius({
        destMeters: 55,
        remainingMeters: 80,
        pastFinalStep: false,
      }),
      false
    );
    assert.equal(
      isInsideArrivalRadius({
        destMeters: AUTO_ARRIVE_NEAR_RADIUS_M + 5,
        remainingMeters: 10,
        pastFinalStep: true,
      }),
      false
    );
  });
});

describe("shouldRestoreTrip", () => {
  const dest = { lat: 35.157, lng: -89.845 };
  const nowMs = 1_800_000_000_000;
  const recent = nowMs - 30 * 60 * 1000;

  it("restores a recent mid-trip save that is far from the destination", () => {
    assert.equal(
      shouldRestoreTrip({
        savedAt: recent,
        lastActiveAt: recent,
        destination: dest,
        nowMs,
        currentPos: { lat: 35.1185, lng: -89.868 },
      }),
      true
    );
  });

  it("does not restore when the current location is within 150 m of the destination", () => {
    assert.equal(
      shouldRestoreTrip({
        savedAt: recent,
        lastActiveAt: recent,
        destination: dest,
        nowMs,
        currentPos: dest,
      }),
      false
    );
    assert.equal(RESTORE_NEAR_DEST_M, 150);
  });

  it("does not restore arrived trips or trips with remaining distance under 50 m", () => {
    assert.equal(
      shouldRestoreTrip({
        savedAt: recent,
        lastActiveAt: recent,
        arrived: true,
        destination: dest,
        nowMs,
        currentPos: { lat: 35.1185, lng: -89.868 },
      }),
      false
    );
    assert.equal(
      shouldRestoreTrip({
        savedAt: recent,
        lastActiveAt: recent,
        remainingMeters: 20,
        destination: dest,
        nowMs,
        currentPos: { lat: 35.1185, lng: -89.868 },
      }),
      false
    );
  });

  it("does not restore trips older than 6 hours or marked ended/arrived", () => {
    assert.equal(
      shouldRestoreTrip({
        savedAt: nowMs - TRIP_RESTORE_MAX_AGE_MS - 1,
        destination: dest,
        nowMs,
        currentPos: { lat: 35.1185, lng: -89.868 },
      }),
      false
    );
    assert.equal(
      shouldRestoreTrip({
        savedAt: recent,
        lastActiveAt: recent,
        ended: true,
        destination: dest,
        nowMs,
        currentPos: { lat: 35.1185, lng: -89.868 },
      }),
      false
    );
    assert.equal(
      shouldRestoreTrip({
        savedAt: recent,
        lastActiveAt: recent,
        arrived: true,
        destination: dest,
        nowMs,
        currentPos: { lat: 35.1185, lng: -89.868 },
      }),
      false
    );
  });

  it("falls back to the age check when location is unavailable", () => {
    assert.equal(
      shouldRestoreTrip({
        savedAt: recent,
        lastActiveAt: recent,
        destination: dest,
        nowMs,
        currentPos: null,
      }),
      true
    );
    assert.equal(
      shouldRestoreTrip({
        savedAt: nowMs - TRIP_RESTORE_MAX_AGE_MS - 5,
        destination: dest,
        nowMs,
        currentPos: null,
      }),
      false
    );
  });
});
