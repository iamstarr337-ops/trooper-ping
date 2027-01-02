import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  camerasProofLine,
  paywallSocialProofLine,
  qualifyingSocialProofLines,
} from "./socialProof";

describe("paywallSocialProofLine", () => {
  it("keeps driver and report lines when they qualify", () => {
    assert.equal(
      paywallSocialProofLine({
        activeNearby: 12,
        reportsLast7Days: 8,
        cameraStates: 34,
      }),
      "🟢 12 drivers active nearby"
    );
    assert.equal(
      paywallSocialProofLine({
        activeNearby: 3,
        reportsLast7Days: 8,
        cameraStates: 34,
      }),
      "8 trooper reports this week nearby"
    );
  });

  it("does not fall back to the cameras line on the paywall", () => {
    assert.equal(
      paywallSocialProofLine({
        activeNearby: 2,
        reportsLast7Days: 1,
        cameraStates: 34,
      }),
      null
    );
    assert.equal(paywallSocialProofLine(null), null);
  });
});

describe("qualifyingSocialProofLines", () => {
  it("still includes the cameras line on the map pill", () => {
    const lines = qualifyingSocialProofLines({
      activeNearby: 0,
      reportsLast7Days: 0,
      cameraStates: 34,
    });
    assert.deepEqual(lines, [camerasProofLine(34)]);
  });
});
