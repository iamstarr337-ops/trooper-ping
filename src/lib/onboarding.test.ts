import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ONBOARDING_DONE_KEY,
  onboardingTrialCopy,
  readOnboardingDone,
  shouldShowOnboarding,
  writeOnboardingDone,
} from "./onboarding";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key: string, value: string) {
      data[key] = value;
    },
  };
}

describe("onboarding gating", () => {
  it("shows only on first open and never during navigation", () => {
    assert.equal(
      shouldShowOnboarding({ completed: false, navigating: false }),
      true
    );
    assert.equal(
      shouldShowOnboarding({ completed: true, navigating: false }),
      false
    );
    assert.equal(
      shouldShowOnboarding({ completed: false, navigating: true }),
      false
    );
  });

  it("reads and writes the localStorage completion flag", () => {
    const store = memoryStorage();
    assert.equal(readOnboardingDone(store), false);
    writeOnboardingDone(store);
    assert.equal(store.getItem(ONBOARDING_DONE_KEY), "1");
    assert.equal(readOnboardingDone(store), true);
  });

  it("mentions a trial only when trials are active", () => {
    assert.equal(
      onboardingTrialCopy({ trialDays: 7, trialAlreadyUsed: false }),
      "Free trial available."
    );
    assert.equal(
      onboardingTrialCopy({ trialDays: 0, trialAlreadyUsed: false }),
      null
    );
    assert.equal(
      onboardingTrialCopy({ trialDays: 7, trialAlreadyUsed: true }),
      null
    );
  });
});
