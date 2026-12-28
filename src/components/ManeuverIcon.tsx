export type ManeuverIconKind =
  | "straight"
  | "left"
  | "right"
  | "slight-left"
  | "slight-right"
  | "sharp-left"
  | "sharp-right"
  | "uturn"
  | "merge"
  | "ramp"
  | "roundabout"
  | "arrive";

export function maneuverIconKind(
  type: string | null | undefined,
  modifier: string | null | undefined
): ManeuverIconKind {
  const maneuver = (type || "").toLowerCase();
  const mod = (modifier || "").toLowerCase();
  if (maneuver === "arrive") return "arrive";
  if (
    maneuver === "roundabout" ||
    maneuver === "rotary" ||
    maneuver === "exit roundabout" ||
    maneuver === "exit rotary" ||
    maneuver === "roundabout turn"
  ) {
    return "roundabout";
  }
  if (maneuver === "merge") return "merge";
  if (maneuver === "on ramp" || maneuver === "off ramp" || maneuver === "fork") {
    return "ramp";
  }
  if (mod === "uturn") return "uturn";
  if (mod === "slight left") return "slight-left";
  if (mod === "slight right") return "slight-right";
  if (mod === "sharp left") return "sharp-left";
  if (mod === "sharp right") return "sharp-right";
  if (mod === "left") return "left";
  if (mod === "right") return "right";
  return "straight";
}

function Arrow({ d }: { d: string }) {
  return (
    <svg width="32" height="32" viewBox="0 0 48 48" fill="none" aria-hidden>
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Original turn glyphs. Stroke art only — not copied from any map vendor. */
export default function ManeuverIcon({
  type,
  modifier,
}: {
  type?: string | null;
  modifier?: string | null;
}) {
  const kind = maneuverIconKind(type, modifier);
  switch (kind) {
    case "left":
      return <Arrow d="M28 40V22c0-4-3-7-8-7H12M18 9l-8 6 8 6" />;
    case "right":
      return <Arrow d="M20 40V22c0-4 3-7 8-7h8M30 9l8 6-8 6" />;
    case "slight-left":
      return <Arrow d="M30 40V26c0-6-4-10-10-12L12 10M18 6l-8 4 6 7" />;
    case "slight-right":
      return <Arrow d="M18 40V26c0-6 4-10 10-12l8-4M30 6l8 4-6 7" />;
    case "sharp-left":
      return <Arrow d="M32 40V28c0-8-6-12-14-12H10M16 10l-8 6 8 6" />;
    case "sharp-right":
      return <Arrow d="M16 40V28c0-8 6-12 14-12h8M32 10l8 6-8 6" />;
    case "uturn":
      return (
        <Arrow d="M16 40V20c0-7 5-12 12-12s12 5 12 12v6M34 20l6 6 6-6" />
      );
    case "merge":
      return <Arrow d="M16 40V24l8-8M32 40V24l-8-8M24 16V8M18 14l6-6 6 6" />;
    case "ramp":
      return <Arrow d="M14 40V22l20-12M26 8h10v10" />;
    case "roundabout":
      return (
        <svg width="32" height="32" viewBox="0 0 48 48" fill="none" aria-hidden>
          <circle
            cx="24"
            cy="24"
            r="10"
            stroke="currentColor"
            strokeWidth="3.4"
          />
          <path
            d="M24 40V34M24 14V8M18 11l6-5 6 5"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "arrive":
      return (
        <svg width="32" height="32" viewBox="0 0 48 48" fill="none" aria-hidden>
          <path
            d="M24 6c-7 0-12 5.4-12 12.2C12 27 24 42 24 42s12-15 12-23.8C36 11.4 31 6 24 6z"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="18" r="4" fill="currentColor" />
        </svg>
      );
    default:
      return <Arrow d="M24 40V12M16 20l8-10 8 10" />;
  }
}
