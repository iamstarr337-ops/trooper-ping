import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { demoModeEnabled } from "./demoMode";
import {
  EMPTY_NEARBY_HEADER,
  FREE_PING_DELAY_MS,
  filterPingsForViewer,
  filterPublicLivePings,
  isFreeDelayedPing,
  nearbyHeaderStatus,
} from "./pingAccess";
import type { Ping } from "./types";

function ping(partial: Partial<Ping> & Pick<Ping, "id" | "lat" | "lng">): Ping {
  return {
    type: "parked",
    createdAt: new Date().toISOString(),
    flags: 0,
    confirmations: 0,
    goneVotes: 0,
    anonymous: true,
    ...partial,
  };
}

describe("demoModeEnabled", () => {
  it("is off in production unless DEMO_MODE is explicit", () => {
    assert.equal(demoModeEnabled({ NODE_ENV: "production" }), false);
    assert.equal(
      demoModeEnabled({ NODE_ENV: "production", DEMO_MODE: "true" }),
      true
    );
    assert.equal(
      demoModeEnabled({ NODE_ENV: "development", DEMO_MODE: "off" }),
      false
    );
  });

  it("stays on outside production by default", () => {
    assert.equal(demoModeEnabled({ NODE_ENV: "development" }), true);
    assert.equal(demoModeEnabled({ NODE_ENV: "test" }), true);
  });
});

describe("demo filtering", () => {
  const real = ping({
    id: "real",
    lat: 35.15,
    lng: -90.05,
    reporterId: "driver-1",
  });
  const marked = ping({
    id: "demo-flag",
    lat: 30.28,
    lng: -97.73,
    demo: true,
  });
  const austinSeed = ping({
    id: "austin-seed",
    lat: 30.2849,
    lng: -97.7341,
  });

  it("drops demo:true and legacy Austin seeds when demo mode is off", () => {
    const kept = filterPublicLivePings([real, marked, austinSeed], {
      demoMode: false,
    });
    assert.deepEqual(
      kept.map((row) => row.id),
      ["real"]
    );
  });

  it("keeps demo rows only when demo mode is on", () => {
    const kept = filterPublicLivePings([real, marked], { demoMode: true });
    assert.equal(kept.length, 2);
  });
});

describe("free-user 15-minute delay", () => {
  const now = Date.parse("2027-01-02T12:00:00.000Z");

  it("hides pings younger than 15 minutes from free users", () => {
    const fresh = ping({
      id: "fresh",
      lat: 35.1,
      lng: -90.0,
      createdAt: new Date(now - 14 * 60_000).toISOString(),
    });
    const delayed = ping({
      id: "old",
      lat: 35.1,
      lng: -90.0,
      createdAt: new Date(now - FREE_PING_DELAY_MS).toISOString(),
    });
    assert.equal(isFreeDelayedPing(fresh, now), false);
    assert.equal(isFreeDelayedPing(delayed, now), true);

    const free = filterPingsForViewer([fresh, delayed], false, now);
    assert.deepEqual(
      free.map((row) => row.id),
      ["old"]
    );
    assert.equal(free[0]?.delayed, true);

    const pro = filterPingsForViewer([fresh, delayed], true, now);
    assert.deepEqual(
      pro.map((row) => row.id),
      ["fresh", "old"]
    );
    assert.equal(pro[0]?.delayed, undefined);
  });

  it("uses confirmation freshness so a just-confirmed ping stays live", () => {
    const confirmed = ping({
      id: "confirmed",
      lat: 35.1,
      lng: -90.0,
      createdAt: new Date(now - 40 * 60_000).toISOString(),
      freshAt: new Date(now - 2 * 60_000).toISOString(),
    });
    assert.equal(isFreeDelayedPing(confirmed, now), false);
    assert.equal(filterPingsForViewer([confirmed], false, now).length, 0);
  });
});

describe("honest header counts", () => {
  it("shows an empty state instead of a fake number", () => {
    assert.equal(nearbyHeaderStatus(0), EMPTY_NEARBY_HEADER);
    assert.equal(nearbyHeaderStatus(3), "3 nearby");
  });
});
