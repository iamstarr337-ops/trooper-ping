"use client";

import type { Camera } from "@/lib/cameras/types";
import type { EnforcementCamera } from "@/lib/enforcementCameras";

function enforcementKindLabel(kind: EnforcementCamera["kind"]): string {
  if (kind === "red_light") return "Red-light camera";
  if (kind === "school_zone") return "School-zone speed camera";
  return "Speed camera";
}
import { pingFreshnessAt, pingTypeLabel, type Ping } from "@/lib/types";
import type { PlaceResult } from "@/lib/places";
import { formatDistanceMiles } from "@/lib/places";
import CameraFeed from "./CameraFeed";
import { X } from "lucide-react";

function ageLabel(createdAt: string): string {
  const mins = Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
}

interface FeatureCardProps {
  ping?: Ping | null;
  camera?: Camera | null;
  enforcement?: EnforcementCamera | null;
  place?: PlaceResult | null;
  distanceKm?: number | null;
  onClose: () => void;
  onFlag?: (id: string) => void;
  onDirections?: () => void;
}

export default function FeatureCard({
  ping,
  camera,
  enforcement,
  place,
  distanceKm,
  onClose,
  onFlag,
  onDirections,
}: FeatureCardProps) {
  if (!ping && !camera && !place && !enforcement) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[calc(var(--tp-sheet-collapsed)+var(--tp-safe-bottom)+8px)]">
      <div
        className="tp-glass tp-feature-card pointer-events-auto w-full max-w-md rounded-[24px] p-4 shadow-2xl"
        onPointerDown={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {ping && (
              <>
                <p className="text-[11px] font-bold uppercase tracking-wider text-orange-300">
                  {ping.type === "speed_check" ? "Speed check" : "Trooper ping"}
                </p>
                <h2 className="text-lg font-extrabold tracking-tight">
                  {pingTypeLabel(ping.type)}
                </h2>
                <p className="text-xs text-zinc-400">
                  {ping.delayed ? "15+ min ago" : ageLabel(pingFreshnessAt(ping))}
                  {ping.anonymous ? " · anon" : ""}
                  {distanceKm != null ? ` · ${formatDistanceMiles(distanceKm)}` : ""}
                </p>
              </>
            )}
            {enforcement && (
              <>
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  {enforcementKindLabel(enforcement.kind)}
                </p>
                <h2 className="text-lg font-extrabold tracking-tight leading-snug">
                  {enforcement.name}
                </h2>
                <p className="text-xs text-zinc-400">
                  {enforcement.source}
                  {distanceKm != null ? ` · ${formatDistanceMiles(distanceKm)}` : ""}
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {enforcement.attribution || "© OpenStreetMap contributors"}
                </p>
              </>
            )}
            {camera && (
              <>
                <p className="text-[11px] font-bold uppercase tracking-wider text-brand-teal">
                  DOT camera · {camera.state}
                </p>
                <h2 className="text-lg font-extrabold tracking-tight leading-snug">
                  {camera.name}
                </h2>
                <p className="text-xs text-zinc-400">
                  {camera.credit}
                  {distanceKm != null ? ` · ${formatDistanceMiles(distanceKm)}` : ""}
                </p>
              </>
            )}
            {place && (
              <button
                type="button"
                onClick={onDirections}
                disabled={!onDirections}
                className="min-w-0 text-left disabled:opacity-100"
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  {place.category}
                </p>
                <h2 className="text-lg font-extrabold tracking-tight leading-snug">
                  {place.name}
                </h2>
                <p className="text-xs text-zinc-400">
                  {place.subtitle}
                  {place.distanceKm != null
                    ? ` · ${formatDistanceMiles(place.distanceKm)}`
                    : ""}
                </p>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 min-h-[32px] w-8 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-full bg-white/10 text-zinc-200"
            aria-label="Close"
          >
            <X size={18} strokeWidth={2} aria-hidden />
          </button>
        </div>

        {ping?.note && (
          <p className="mt-1 text-sm italic text-zinc-200">&ldquo;{ping.note}&rdquo;</p>
        )}
        {ping && onFlag && (
          <button
            type="button"
            onClick={() => onFlag(ping.id)}
            className="mt-3 w-full rounded-2xl border border-red-400/30 bg-red-500/10 py-2.5 text-sm font-semibold text-red-200"
          >
            Flag as inaccurate
          </button>
        )}
        {camera && (
          <div
            className="touch-manipulation"
            onPointerDown={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
          >
            <CameraFeed key={camera.id} camera={camera} />
          </div>
        )}
        {place && onDirections && (
          <button
            type="button"
            onClick={onDirections}
            data-testid="place-directions"
            className="mt-3 w-full rounded-2xl bg-brand-teal py-3 text-sm font-extrabold text-zinc-950"
          >
            Directions
          </button>
        )}
        {place && (
          <p className="mt-2 text-[11px] text-zinc-500">
            Place data © OpenStreetMap contributors, Esri
          </p>
        )}
      </div>
    </div>
  );
}
