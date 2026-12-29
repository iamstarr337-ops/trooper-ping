"use client";

import { X } from "lucide-react";
import type { PlaceResult } from "@/lib/places";
import { formatNavDistance, formatNavDuration, formatEtaClock } from "@/lib/navFormat";
import { formatStraightLineMiles, poiCategoryForPlace } from "@/lib/poiIcons";
import PoiCategoryBadge from "./PoiCategoryBadge";
import StreetViewStrip from "./StreetViewStrip";

export interface PlaceDriveInfo {
  distanceMeters: number;
  durationSeconds: number;
}

interface PlaceCardProps {
  place: PlaceResult;
  straightLineKm: number | null;
  drive: PlaceDriveInfo | null;
  driveLoading: boolean;
  driveError: string | null;
  gpsReady: boolean;
  nameLoading?: boolean;
  onGo: () => void;
  onClose: () => void;
}

export default function PlaceCard({
  place,
  straightLineKm,
  drive,
  driveLoading,
  driveError,
  gpsReady,
  nameLoading = false,
  onGo,
  onClose,
}: PlaceCardProps) {
  const category = poiCategoryForPlace(place);
  const now = Date.now();
  const title = (place.name || "").trim() || category.label;
  const address = (place.subtitle || "").trim();

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[calc(var(--tp-sheet-collapsed)+var(--tp-safe-bottom)+8px)]">
      <div
        className="tp-glass tp-feature-card pointer-events-auto w-full max-w-md rounded-[24px] p-4 shadow-2xl"
        onPointerDown={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <PoiCategoryBadge place={place} category={category} size={40} />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand-teal">
              {place.category || category.label}
            </p>
            {nameLoading ? (
              <div
                className="mt-0.5 h-5 w-40 animate-pulse rounded bg-white/15"
                aria-label="Loading place name"
              />
            ) : (
              <h2 className="truncate text-lg font-extrabold tracking-tight leading-snug">
                {title}
              </h2>
            )}
            {address ? (
              <p className="truncate text-xs text-zinc-400">{address}</p>
            ) : null}
            {gpsReady && straightLineKm != null && (
              <p className="mt-1 text-sm font-extrabold tabular-nums text-zinc-100">
                {formatStraightLineMiles(straightLineKm)}
                <span className="ml-1 text-[11px] font-semibold text-zinc-400">
                  away
                </span>
              </p>
            )}
            {gpsReady && drive && (
              <p className="mt-0.5 text-[13px] font-semibold text-zinc-200">
                {formatNavDistance(drive.distanceMeters)} drive ·{" "}
                {formatNavDuration(drive.durationSeconds)} ·{" "}
                {formatEtaClock(now, drive.durationSeconds)}
              </p>
            )}
            {gpsReady && driveLoading && !drive && (
              <p className="mt-0.5 text-[12px] text-zinc-400">
                Finding driving route…
              </p>
            )}
            {gpsReady && driveError && !drive && (
              <p className="mt-0.5 text-[12px] font-semibold text-amber-200">
                {driveError}
              </p>
            )}
            {!gpsReady && (
              <p className="mt-1 text-[12px] text-zinc-400">
                Turn on GPS for distance and directions.
              </p>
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

        <StreetViewStrip lat={place.lat} lng={place.lng} />

        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          <button
            type="button"
            data-testid="place-go"
            onClick={onGo}
            className="rounded-2xl bg-brand-teal py-3.5 text-base font-extrabold text-zinc-950"
          >
            Go
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl bg-white/10 px-4 py-3.5 text-sm font-bold text-white"
          >
            Close
          </button>
        </div>
        <p className="mt-2 text-[11px] text-zinc-500">
          Place data © OpenStreetMap contributors
        </p>
      </div>
    </div>
  );
}
