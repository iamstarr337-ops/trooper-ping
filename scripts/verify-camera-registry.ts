import {
  CAMERA_ADAPTERS,
  assertAdapterRegistry,
} from "../src/lib/cameras/registry";
import {
  STATE_BOUNDS,
  STATE_CREDITS,
  SUPPORTED_CAMERA_STATES,
  isFarFromCameraStates,
  statesIntersectingBounds,
} from "../src/lib/cameras/types";

function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

assertAdapterRegistry();

if (SUPPORTED_CAMERA_STATES.length !== 34) {
  fail(`expected 34 supported states, got ${SUPPORTED_CAMERA_STATES.length}`);
}

const expected = [
  "TN",
  "MS",
  "AK",
  "AL",
  "AZ",
  "CA",
  "CT",
  "DE",
  "FL",
  "GA",
  "HI",
  "IA",
  "ID",
  "IL",
  "IN",
  "KS",
  "LA",
  "MD",
  "ME",
  "MI",
  "MO",
  "NC",
  "ND",
  "NE",
  "NH",
  "NM",
  "NV",
  "OR",
  "PA",
  "TX",
  "UT",
  "VT",
  "WA",
  "WI",
];

for (const state of expected) {
  if (!SUPPORTED_CAMERA_STATES.includes(state as (typeof SUPPORTED_CAMERA_STATES)[number])) {
    fail(`missing supported state ${state}`);
  }
  if (typeof CAMERA_ADAPTERS[state as keyof typeof CAMERA_ADAPTERS] !== "function") {
    fail(`adapter not wired for ${state}`);
  }
  if (!STATE_BOUNDS[state as keyof typeof STATE_BOUNDS]) {
    fail(`missing STATE_BOUNDS for ${state}`);
  }
  if (!STATE_CREDITS[state as keyof typeof STATE_CREDITS]) {
    fail(`missing credit for ${state}`);
  }
}

if (Object.keys(CAMERA_ADAPTERS).length !== 34) {
  fail(`adapter registry size ${Object.keys(CAMERA_ADAPTERS).length} !== 34`);
}

// Austin TX should be inside coverage; mid-Pacific should be far.
if (isFarFromCameraStates(30.2672, -97.7431)) {
  fail("Austin should be inside supported camera coverage");
}
if (!isFarFromCameraStates(0, 0)) {
  fail("0,0 should be far from camera states");
}

const austinHits = statesIntersectingBounds({
  minLat: 30.1,
  maxLat: 30.4,
  minLng: -97.9,
  maxLng: -97.5,
});
if (!austinHits.includes("TX")) {
  fail(`Austin viewport should include TX, got ${austinHits.join(",")}`);
}

console.log(
  `OK: ${SUPPORTED_CAMERA_STATES.length} camera adapters wired (${SUPPORTED_CAMERA_STATES.join(",")})`
);
