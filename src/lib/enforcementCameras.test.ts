import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  camerasFromOverpassElements,
  classifyEnforcementTags,
  isAlprOrPlateReader,
} from "./enforcementCameras";

describe("enforcement camera classification", () => {
  it("keeps speed, red-light, and school-zone cameras", () => {
    assert.equal(
      classifyEnforcementTags({ highway: "speed_camera", maxspeed: "45" }),
      "speed"
    );
    assert.equal(
      classifyEnforcementTags({
        type: "enforcement",
        enforcement: "traffic_signals",
      }),
      "red_light"
    );
    assert.equal(
      classifyEnforcementTags({
        highway: "speed_camera",
        "zone:maxspeed": "school",
      }),
      "school_zone"
    );
  });

  it("drops plate readers, weigh stations, and incomplete relations", () => {
    assert.equal(
      isAlprOrPlateReader({
        highway: "speed_camera",
        name: "flock camera 3",
      }),
      true
    );
    assert.equal(
      classifyEnforcementTags({
        highway: "speed_camera",
        name: "flock camera 3",
      }),
      null
    );
    assert.equal(
      classifyEnforcementTags({ type: "enforcement", enforcement: "maxweight" }),
      null
    );
    assert.equal(classifyEnforcementTags({ type: "enforcement" }), null);
  });

  it("builds map points from Overpass nodes and relation centers", () => {
    const cameras = camerasFromOverpassElements([
      {
        type: "node",
        id: 1,
        lat: 35.23,
        lon: -85.17,
        tags: { highway: "speed_camera" },
      },
      {
        type: "relation",
        id: 2,
        center: { lat: 36.6, lon: -87.28 },
        tags: { type: "enforcement", enforcement: "traffic_signals" },
      },
      {
        type: "node",
        id: 3,
        lat: 34.14,
        lon: -92.67,
        tags: { highway: "speed_camera", name: "flock camera 3" },
      },
    ]);
    assert.equal(cameras.length, 2);
    assert.equal(cameras[0]?.kind, "speed");
    assert.equal(cameras[1]?.kind, "red_light");
  });
});
