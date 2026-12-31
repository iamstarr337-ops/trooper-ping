"use client";

import type { NavLane } from "@/lib/laneGuidance";

interface LaneStripProps {
  lanes: NavLane[];
}

function rotationFor(indication: string): number {
  switch (indication) {
    case "sharp left":
      return -90;
    case "left":
      return -70;
    case "slight left":
      return -35;
    case "slight right":
      return 35;
    case "right":
      return 70;
    case "sharp right":
      return 90;
    case "uturn":
      return 180;
    default:
      return 0;
  }
}

function LaneArrow({
  indications,
  activeDirection,
  valid,
}: {
  indications: string[];
  activeDirection?: string | null;
  valid: boolean;
}) {
  const shown =
    valid && activeDirection && indications.includes(activeDirection)
      ? [activeDirection]
      : indications.filter((item) => item !== "none");
  const arrows = shown.length ? shown : ["straight"];
  const color = valid ? "#00D1C1" : "rgba(226, 232, 240, 0.28)";

  return (
    <svg
      viewBox="0 0 32 40"
      width="22"
      height="28"
      aria-hidden
      className="shrink-0"
    >
      {arrows.map((indication) => (
        <g
          key={indication}
          transform={`rotate(${rotationFor(indication)} 16 22)`}
        >
          <path
            d="M16 34 V12"
            fill="none"
            stroke={color}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M16 6 L22.5 15.5 H9.5 Z"
            fill={color}
          />
        </g>
      ))}
    </svg>
  );
}

/** Glanceable lane strip: every lane, valid lanes in teal, others dimmed. */
export default function LaneStrip({ lanes }: LaneStripProps) {
  if (lanes.length < 2) return null;
  const validCount = lanes.filter((lane) => lane.valid).length;
  const label =
    validCount === 1
      ? "Use the highlighted lane"
      : `Use the ${validCount} highlighted lanes`;

  return (
    <div
      data-testid="lane-strip"
      className="mx-auto mt-2 flex w-full max-w-lg items-center justify-center gap-1.5 rounded-full bg-[#10141c]/80 px-3 py-2 shadow-xl ring-1 ring-white/15 backdrop-blur-md"
      role="img"
      aria-label={label}
    >
      {lanes.map((lane, index) => (
        <span
          key={`${index}-${lane.indications.join("-")}`}
          className={`flex h-10 min-w-[28px] items-center justify-center rounded-full px-1 ${
            lane.valid ? "bg-brand-teal/20" : "bg-white/5"
          }`}
        >
          <LaneArrow
            indications={lane.indications}
            activeDirection={lane.activeDirection}
            valid={lane.valid}
          />
        </span>
      ))}
    </div>
  );
}
