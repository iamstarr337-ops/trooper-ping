import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isRoadAlertExpired,
  parseThroughDateMs,
} from "./roadAlertExpiry";

describe("road alert expiry", () => {
  const nowMs = Date.parse("2027-01-01T16:00:00Z");

  it("uses the provider end time when it is present", () => {
    assert.equal(
      isRoadAlertExpired(
        {
          endsAt: "2026-12-16T00:00:00-06:00",
          detail: "Resurfacing through Wed 12/16/2026",
        },
        nowMs
      ),
      true
    );
    assert.equal(
      isRoadAlertExpired(
        { endsAt: "2027-06-01T00:00:00-05:00", detail: "Lane closures" },
        nowMs
      ),
      false
    );
  });

  it("parses a through-date from the description when no end field exists", () => {
    const endMs = parseThroughDateMs(
      "Interstate 55 NB and SB in Shelby County - between MILE MARKER 3 and MILE MARKER 6 Resurfacing will result in lane closures Mon 08/03/2026 through Wed 12/16/2026 from 8:00 PM to 6:00 AM (CT)."
    );
    assert.ok(endMs != null);
    assert.equal(
      isRoadAlertExpired(
        {
          detail:
            "Interstate 55 NB and SB in Shelby County – between MILE MARKER 3 and MILE MARKER 6 Resurfacing will result in lane closures Mon 08/03/2026 through Wed 12/16/2026",
        },
        nowMs
      ),
      true
    );
  });

  it("keeps alerts with no end time", () => {
    assert.equal(
      isRoadAlertExpired({ detail: "Crash blocking the right lane" }, nowMs),
      false
    );
  });
});
