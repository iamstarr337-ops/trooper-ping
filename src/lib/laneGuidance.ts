/** Lane strips and spoken lane cues for an upcoming maneuver. */

export interface NavLane {
  /** Left-to-right indications painted on this lane. */
  indications: string[];
  /** True when this lane can complete the upcoming maneuver. */
  valid: boolean;
  active?: boolean;
  activeDirection?: string | null;
}

export const HIGHWAY_LANE_METERS = 1609.344; // ~1 mile
export const SURFACE_LANE_METERS = 321.869; // ~0.2 mile

const HIGHWAY_NAME =
  /\b(i[- ]?\d+|interstate|freeway|expressway|hwy|highway|us[- ]?\d+|sr[- ]?\d+|tn[- ]?\d+)\b/i;

export function isHighwayStep(step: {
  streetName?: string;
  maneuverType?: string;
  instruction?: string;
} | null | undefined, speedLimitMph?: number | null): boolean {
  if (!step) return false;
  const type = (step.maneuverType || "").toLowerCase();
  if (type === "on ramp" || type === "off ramp" || type === "merge" || type === "fork") {
    return true;
  }
  const text = `${step.streetName || ""} ${step.instruction || ""}`;
  if (HIGHWAY_NAME.test(text)) return true;
  if (speedLimitMph != null && speedLimitMph >= 50) return true;
  return false;
}

export function laneRevealMeters(
  step: {
    streetName?: string;
    maneuverType?: string;
    instruction?: string;
  } | null | undefined,
  speedLimitMph?: number | null
): number {
  return isHighwayStep(step, speedLimitMph)
    ? HIGHWAY_LANE_METERS
    : SURFACE_LANE_METERS;
}

export function shouldShowLanes(opts: {
  lanes: NavLane[] | undefined;
  distanceMeters: number;
  streetName?: string;
  maneuverType?: string;
  instruction?: string;
  speedLimitMph?: number | null;
  arrived?: boolean;
}): boolean {
  if (opts.arrived) return false;
  if (!opts.lanes || opts.lanes.length < 2) return false;
  if (!opts.lanes.some((lane) => lane.valid)) return false;
  const limit = laneRevealMeters(opts, opts.speedLimitMph);
  return opts.distanceMeters <= limit && opts.distanceMeters >= 0;
}

function ordinalSide(valid: boolean[], fromRight: boolean): string | null {
  const n = valid.length;
  if (n === 0) return null;
  const indexes = valid
    .map((ok, i) => (ok ? i : -1))
    .filter((i) => i >= 0);
  if (indexes.length === 0 || indexes.length === n) return null;

  const first = indexes[0];
  const last = indexes[indexes.length - 1];
  const consecutive = last - first + 1 === indexes.length;
  if (!consecutive) return null;

  if (fromRight) {
    if (last !== n - 1) return null;
    if (indexes.length === 1) return "the right lane";
    if (indexes.length === 2) return "the right two lanes";
    return `the right ${indexes.length} lanes`;
  }
  if (first !== 0) return null;
  if (indexes.length === 1) return "the left lane";
  if (indexes.length === 2) return "the left two lanes";
  return `the left ${indexes.length} lanes`;
}

/** Driver-facing cue such as "use the right two lanes". */
export function laneVoicePhrase(lanes: NavLane[] | undefined): string | null {
  if (!lanes || lanes.length < 2) return null;
  const valid = lanes.map((lane) => lane.valid);
  if (!valid.some(Boolean) || valid.every(Boolean)) return null;

  const right = ordinalSide(valid, true);
  if (right) return `use ${right}`;
  const left = ordinalSide(valid, false);
  if (left) return `use ${left}`;

  const only = valid
    .map((ok, i) => (ok ? i : -1))
    .filter((i) => i >= 0);
  if (only.length === 1) {
    const i = only[0];
    if (i === 0) return "use the left lane";
    if (i === lanes.length - 1) return "use the right lane";
    return "use the middle lane";
  }
  return "use the highlighted lanes";
}

export function withLaneVoice(instruction: string, lanes: NavLane[] | undefined): string {
  const phrase = laneVoicePhrase(lanes);
  if (!phrase) return instruction;
  const trimmed = instruction.trim().replace(/[.]+$/, "");
  if (!trimmed) return phrase.charAt(0).toUpperCase() + phrase.slice(1);
  if (trimmed.toLowerCase().includes("lane")) return instruction;
  return `${trimmed}. ${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}`;
}

const INDICATION_SET = new Set([
  "none",
  "straight",
  "sharp left",
  "left",
  "slight left",
  "slight right",
  "right",
  "sharp right",
  "uturn",
]);

export function normalizeIndications(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ["straight"];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const value = item.trim().toLowerCase();
    if (!INDICATION_SET.has(value)) continue;
    if (!out.includes(value)) out.push(value);
  }
  return out.length ? out : ["straight"];
}

export function readLane(raw: unknown): NavLane | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as {
    indications?: unknown;
    directions?: unknown;
    valid?: unknown;
    active?: unknown;
    valid_indication?: unknown;
    active_direction?: unknown;
  };
  const indications = normalizeIndications(row.indications ?? row.directions);
  const valid = row.valid === true || (row.valid == null && row.active === true);
  const activeDirection =
    typeof row.valid_indication === "string"
      ? row.valid_indication
      : typeof row.active_direction === "string"
        ? row.active_direction
        : null;
  return {
    indications,
    valid: Boolean(valid),
    active: row.active === true,
    activeDirection,
  };
}

export function readLaneList(raw: unknown): NavLane[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const lanes: NavLane[] = [];
  for (const item of raw) {
    const lane = readLane(item);
    if (lane) lanes.push(lane);
  }
  if (lanes.length === 0) return undefined;
  if (!lanes.some((lane) => lane.valid) && lanes.some((lane) => lane.active)) {
    return lanes.map((lane) => ({ ...lane, valid: Boolean(lane.active) }));
  }
  return lanes;
}
