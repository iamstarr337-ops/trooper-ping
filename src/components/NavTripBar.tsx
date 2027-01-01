"use client";

import { formatEtaClock, formatNavDistance, formatNavDuration } from "@/lib/navFormat";
import { MapPin } from "lucide-react";
import Speedometer from "./Speedometer";
import SpeedLimitSign from "./SpeedLimitSign";

interface NavTripBarProps {
  etaMs: number;
  remainingSeconds: number;
  remainingMeters: number;
  trafficBadge?: string | null;
  voiceOn: boolean;
  showRecenter: boolean;
  arrived: boolean;
  routeAlertCount: number;
  speedMph: number | null;
  speedAccuracyM: number | null;
  speedLimitMph?: number | null;
  overLimit?: boolean;
  chromeOpen: boolean;
  onToggleChrome: () => void;
  onToggleVoice: () => void;
  onOverview: () => void;
  onOpenLayers: () => void;
  onReport: () => void;
  onEnd: () => void;
  onDone: () => void;
}

export default function NavTripBar({
  etaMs,
  remainingSeconds,
  remainingMeters,
  trafficBadge,
  voiceOn,
  showRecenter,
  arrived,
  routeAlertCount,
  speedMph,
  speedAccuracyM,
  speedLimitMph = null,
  overLimit = false,
  chromeOpen,
  onToggleChrome,
  onToggleVoice,
  onOverview,
  onOpenLayers,
  onReport,
  onEnd,
  onDone,
}: NavTripBarProps) {
  const etaLabel = formatEtaClock(etaMs, 0);

  return (
    <div className="tp-nav-dock">
      <div className="tp-glass mx-auto w-full max-w-lg rounded-[22px] px-3 py-2 shadow-2xl">
        <button
          type="button"
          onClick={onToggleChrome}
          aria-expanded={chromeOpen}
          aria-label={chromeOpen ? "Hide map controls" : "Show Map & Alerts and Recenter"}
          className="mb-1 flex w-full items-center justify-center"
        >
          <span className="h-1.5 w-10 rounded-full bg-white/35" />
        </button>

        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-brand-teal">
              {arrived ? "Arrived" : "Arrive"}
            </p>
            <p className="text-[22px] font-black leading-none tabular-nums">{etaLabel}</p>
            <p className="mt-0.5 truncate text-[11px] font-semibold text-zinc-300">
              {arrived
                ? "0 min · 0 ft left"
                : `${formatNavDuration(remainingSeconds)} · ${formatNavDistance(remainingMeters)} left`}
            </p>
            {trafficBadge && !arrived && (
              <p className="mt-0.5 truncate text-[11px] font-bold text-emerald-200">
                {trafficBadge}
              </p>
            )}
            {routeAlertCount > 0 && (
              <p className="text-[11px] font-bold text-amber-200">
                {routeAlertCount} on this route
              </p>
            )}
          </div>
          {speedLimitMph != null && <SpeedLimitSign mph={speedLimitMph} compact />}
          <Speedometer
            compact
            mph={speedMph}
            active={speedMph != null}
            accuracyM={speedAccuracyM}
            overLimit={overLimit}
          />
          {!arrived && (
            <button
              type="button"
              onClick={onReport}
              data-testid="nav-report-trooper"
              aria-label="Ping A Trooper Sighting"
              className="inline-flex shrink-0 items-center gap-1 rounded-2xl bg-gradient-to-b from-brand-teal to-brand-teal-hover px-2.5 py-2 text-[12px] font-extrabold text-zinc-950"
            >
              <MapPin size={16} strokeWidth={2} aria-hidden />
              Ping
            </button>
          )}
          {arrived ? (
            <button
              type="button"
              data-testid="nav-done"
              onClick={onDone}
              className="shrink-0 rounded-2xl bg-emerald-400 px-3 py-2 text-[12px] font-extrabold text-zinc-950"
            >
              Done
            </button>
          ) : (
            <button
              type="button"
              onClick={onEnd}
              data-testid="nav-end"
              className="shrink-0 rounded-2xl bg-red-500 px-3 py-2 text-[12px] font-extrabold text-white"
            >
              End
            </button>
          )}
        </div>

        {chromeOpen && (
          <div className="mt-2 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onToggleVoice}
              aria-pressed={voiceOn}
              aria-label={voiceOn ? "Voice guidance on" : "Voice guidance off"}
              className="rounded-2xl bg-white/10 px-2 py-2 text-[12px] font-extrabold"
            >
              {voiceOn ? "Voice On" : "Voice Off"}
            </button>
            <button
              type="button"
              onClick={onOverview}
              className="rounded-2xl bg-white/10 px-2 py-2 text-[12px] font-extrabold"
            >
              {showRecenter ? "Recenter" : "Overview"}
            </button>
            <button
              type="button"
              onClick={onOpenLayers}
              className="whitespace-nowrap rounded-2xl bg-white/10 px-1.5 py-2 text-[11px] font-extrabold"
            >
              Map & Alerts
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
