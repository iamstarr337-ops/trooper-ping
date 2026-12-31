"use client";

import { useEffect } from "react";
import { formatNavDistance } from "@/lib/navFormat";
import { shouldShowLanes } from "@/lib/laneGuidance";
import type { NavStep } from "@/lib/navigation";
import LaneStrip from "./LaneStrip";
import ManeuverIcon from "./ManeuverIcon";

interface ManeuverBannerProps {
  step: NavStep | null;
  thenStep: NavStep | null;
  distanceMeters: number;
  destinationName: string;
  arrived: boolean;
  rerouting: boolean;
  stepsOpen: boolean;
  steps: NavStep[];
  stepIndex: number;
  speedLimitMph?: number | null;
  onToggleSteps: () => void;
}

export default function ManeuverBanner({
  step,
  thenStep,
  distanceMeters,
  destinationName,
  arrived,
  rerouting,
  stepsOpen,
  steps,
  stepIndex,
  speedLimitMph = null,
  onToggleSteps,
}: ManeuverBannerProps) {
  useEffect(() => {
    if (!stepsOpen) return;
    const node = document.getElementById(`nav-step-${stepIndex}`);
    node?.scrollIntoView({ block: "nearest" });
  }, [stepsOpen, stepIndex]);

  const instruction = arrived
    ? "You have arrived"
    : step?.instruction || "Continue on the route";
  const street = arrived ? destinationName : step?.streetName || "";
  const showStreet = Boolean(street) && !instruction.includes(street);
  const thenLabel =
    !arrived && thenStep
      ? thenStep.streetName && thenStep.instruction.includes(thenStep.streetName)
        ? thenStep.instruction
        : thenStep.instruction
      : "";
  const showLanes = shouldShowLanes({
    lanes: step?.lanes,
    distanceMeters,
    streetName: step?.streetName,
    maneuverType: step?.maneuverType,
    instruction: step?.instruction,
    speedLimitMph,
    arrived,
  });

  return (
    <div className="px-3">
      <div className="mx-auto w-full max-w-lg overflow-hidden rounded-[22px] bg-[#07111c] text-white shadow-2xl ring-1 ring-white/15">
        <button
          type="button"
          data-testid="maneuver-banner"
          onClick={onToggleSteps}
          aria-expanded={stepsOpen}
          className="flex w-full items-center gap-3 px-3 py-3 text-left"
        >
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-teal text-zinc-950">
            <ManeuverIcon
              type={arrived ? "arrive" : step?.maneuverType}
              modifier={arrived ? null : step?.maneuverModifier}
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-[28px] font-black leading-none tabular-nums">
                {arrived ? "Now" : formatNavDistance(distanceMeters)}
              </span>
              {rerouting && (
                <span className="rounded-full bg-amber-300 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-zinc-950">
                  Rerouting
                </span>
              )}
            </span>
            <span className="mt-1 block truncate text-[16px] font-extrabold leading-tight">
              {instruction}
            </span>
            {showStreet && (
              <span className="mt-0.5 block truncate text-[12px] font-semibold text-brand-teal-light/80">
                {street}
              </span>
            )}
          </span>
        </button>
        {thenLabel && (
          <div className="border-t border-white/10 px-3 py-1.5 text-[12px] font-semibold text-zinc-200">
            <span className="mr-1 text-brand-teal">Then</span>
            <span className="truncate">{thenLabel}</span>
          </div>
        )}
      </div>
      {showLanes && step?.lanes && <LaneStrip lanes={step.lanes} />}

      {stepsOpen && (
        <div
          className="mx-auto mt-2 max-h-[46dvh] w-full max-w-lg overflow-y-auto rounded-[22px] bg-[#07111c]/95 p-2 shadow-2xl ring-1 ring-white/10"
          data-testid="turn-list"
        >
          {steps.map((item, index) => {
            const current = index === stepIndex;
            return (
              <div
                key={`${item.location[0]}-${item.location[1]}-${index}`}
                id={`nav-step-${index}`}
                className={`flex items-center gap-2 rounded-2xl px-2 py-2 ${
                  current ? "bg-brand-teal/20" : ""
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    current ? "bg-brand-teal text-zinc-950" : "bg-white/10 text-white"
                  }`}
                >
                  <span className="scale-75">
                    <ManeuverIcon
                      type={item.maneuverType}
                      modifier={item.maneuverModifier}
                    />
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold text-white">
                    {item.instruction}
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    {formatNavDistance(item.distanceMeters)}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
