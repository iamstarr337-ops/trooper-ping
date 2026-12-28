"use client";

import { formatEtaClock, formatNavDistance, formatNavDuration } from "@/lib/navFormat";

interface NavTripBarProps {
  etaMs: number;
  remainingSeconds: number;
  remainingMeters: number;
  trafficBadge?: string | null;
  voiceOn: boolean;
  showRecenter: boolean;
  arrived: boolean;
  routeAlertCount: number;
  onToggleVoice: () => void;
  onOverview: () => void;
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
  onToggleVoice,
  onOverview,
  onReport,
  onEnd,
  onDone,
}: NavTripBarProps) {
  const etaLabel = formatEtaClock(etaMs, 0);

  return (
    <div className="tp-nav-dock">
      <div className="tp-glass mx-auto w-full max-w-lg rounded-[24px] p-3 shadow-2xl">
        <div className="mb-2 flex items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
              {arrived ? "Arrived" : "Arrive"}
            </p>
            <p className="text-[28px] font-black leading-none tabular-nums">{etaLabel}</p>
            {trafficBadge && !arrived && (
              <p className="mt-1 text-[11px] font-bold text-emerald-200">{trafficBadge}</p>
            )}
          </div>
          <div className="text-right">
            <p className="text-sm font-extrabold">
              {arrived ? "0 min" : formatNavDuration(remainingSeconds)}
            </p>
            <p className="text-[12px] font-semibold text-zinc-300">
              {arrived ? "0 ft left" : `${formatNavDistance(remainingMeters)} left`}
            </p>
            {routeAlertCount > 0 && (
              <p className="mt-0.5 text-[11px] font-bold text-amber-200">
                {routeAlertCount} on this route
              </p>
            )}
          </div>
        </div>

        {arrived ? (
          <button
            type="button"
            data-testid="nav-done"
            onClick={onDone}
            className="mb-2 w-full rounded-2xl bg-emerald-400 py-3.5 text-base font-extrabold text-zinc-950"
          >
            Done
          </button>
        ) : (
          <button
            type="button"
            onClick={onReport}
            data-testid="nav-report-trooper"
            className="mb-2 w-full whitespace-nowrap rounded-2xl bg-gradient-to-b from-sky-400 to-sky-600 py-2.5 text-[13px] font-extrabold text-zinc-950"
          >
            📍 Ping A Trooper Sighting
          </button>
        )}

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onToggleVoice}
            aria-pressed={voiceOn}
            aria-label={voiceOn ? "Voice guidance on" : "Voice guidance off"}
            className="rounded-2xl bg-white/10 px-2 py-2.5 text-[12px] font-extrabold"
          >
            {voiceOn ? "Voice On" : "Voice Off"}
          </button>
          <button
            type="button"
            onClick={onOverview}
            className="rounded-2xl bg-white/10 px-2 py-2.5 text-[12px] font-extrabold"
          >
            {showRecenter ? "Recenter" : "Overview"}
          </button>
          <button
            type="button"
            onClick={onEnd}
            data-testid="nav-end"
            className="rounded-2xl bg-red-500 px-2 py-2.5 text-[12px] font-extrabold text-white"
          >
            End
          </button>
        </div>
      </div>
    </div>
  );
}
