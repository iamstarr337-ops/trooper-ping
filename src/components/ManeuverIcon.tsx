import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerLeftUp,
  CornerRightUp,
  CornerUpLeft,
  CornerUpRight,
  MapPin,
  Merge,
  Milestone,
  RotateCw,
  Undo2,
  type LucideIcon,
} from "lucide-react";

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

const MANEUVER_ICONS: Record<ManeuverIconKind, LucideIcon> = {
  straight: ArrowUp,
  left: CornerUpLeft,
  right: CornerUpRight,
  "slight-left": ArrowUpLeft,
  "slight-right": ArrowUpRight,
  "sharp-left": CornerLeftUp,
  "sharp-right": CornerRightUp,
  uturn: Undo2,
  merge: Merge,
  ramp: Milestone,
  roundabout: RotateCw,
  arrive: MapPin,
};

/** Lucide turn glyphs — original ISC line icons, not copied from any map vendor. */
export default function ManeuverIcon({
  type,
  modifier,
}: {
  type?: string | null;
  modifier?: string | null;
}) {
  const kind = maneuverIconKind(type, modifier);
  const Icon = MANEUVER_ICONS[kind];
  return <Icon size={32} strokeWidth={2} aria-hidden />;
}
