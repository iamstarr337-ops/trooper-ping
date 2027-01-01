import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldPopRoadAlert } from "./roadAlertPopup";

const route: [number, number][] = [
  [-90.05, 35.1],
  [-90.04, 35.11],
  [-90.03, 35.12],
];

describe("shouldPopRoadAlert", () => {
  const driving = {
    phase: "navigating" as const,
    speedMph: 28,
    stopped: false,
    driver: { lat: 35.1, lng: -90.05 },
    headingDeg: 40,
    route,
  };

  it("pops an alert within 300 m of the active route while moving", () => {
    assert.equal(
      shouldPopRoadAlert({
        ...driving,
        alert: { lat: 35.1008, lng: -90.0492 },
      }),
      true
    );
  });

  it("does not pop while parked, arrived, or with no route under 5 mph", () => {
    const alert = { lat: 35.1004, lng: -90.0496 };
    assert.equal(
      shouldPopRoadAlert({
        ...driving,
        speedMph: 0,
        stopped: true,
        alert,
      }),
      false
    );
    assert.equal(
      shouldPopRoadAlert({
        ...driving,
        phase: "arrived",
        alert,
      }),
      false
    );
    assert.equal(
      shouldPopRoadAlert({
        ...driving,
        route: null,
        speedMph: 3,
        alert,
      }),
      false
    );
  });

  it("does not pop a nearby off-route alert that is behind the driver", () => {
    assert.equal(
      shouldPopRoadAlert({
        ...driving,
        headingDeg: 40,
        alert: { lat: 35.096, lng: -90.054 },
      }),
      false
    );
  });

  it("pops an off-route alert within 1 km ahead while moving", () => {
    assert.equal(
      shouldPopRoadAlert({
        ...driving,
        headingDeg: 40,
        alert: { lat: 35.104, lng: -90.046 },
      }),
      true
    );
  });
});
