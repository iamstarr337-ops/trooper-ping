import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldShowSavedRouteToast } from "./savedRouteToast";

describe("shouldShowSavedRouteToast", () => {
  it("hides the toast while online after a successful fetch", () => {
    assert.equal(
      shouldShowSavedRouteToast({
        online: true,
        fetchFailed: false,
        arrived: false,
        usingSavedRoute: true,
      }),
      false
    );
  });

  it("shows the toast when offline or a live route fetch failed", () => {
    assert.equal(
      shouldShowSavedRouteToast({
        online: false,
        fetchFailed: false,
        arrived: false,
        usingSavedRoute: true,
      }),
      true
    );
    assert.equal(
      shouldShowSavedRouteToast({
        online: true,
        fetchFailed: true,
        arrived: false,
        usingSavedRoute: true,
      }),
      true
    );
  });

  it("never shows the toast in the arrived phase", () => {
    assert.equal(
      shouldShowSavedRouteToast({
        online: false,
        fetchFailed: true,
        arrived: true,
        usingSavedRoute: true,
      }),
      false
    );
  });
});
