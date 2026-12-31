"use client";

import {
  formatEtaClock,
  formatNavDistance,
  formatNavDuration,
  formatTrafficBadge,
} from "@/lib/navFormat";
import type { NavRoute } from "@/lib/navigation";
import { X } from "lucide-react";

interface RoutePreviewCardProps {
  destinationName: string;
  routes: NavRoute[];
  selectedId: string | null;
  loading: boolean;
  error: string | null;
  originApproximate: boolean;
  routeAlertCount: number;
  trafficAware: boolean;
  onSelect: (id: string) => void;
  onStart: () => void;
  onClose: () => void;
  onEnableGps: () => void;
  offlineReady?: boolean;
}

export default function RoutePreviewCard({
  destinationName,
  routes,
  selectedId,
  loading,
  error,
  originApproximate,
  routeAlertCount,
  trafficAware,
  onSelect,
  onStart,
  onClose,
  onEnableGps,
  offlineReady = false,
}: RoutePreviewCardProps) {
  const now = Date.now();
  const selected =
    routes.find((route) => route.id === selectedId) ?? routes[0] ?? null;
  const trafficBadge = formatTrafficBadge(
    selected
      ? {
          trafficAware: selected.trafficAware ?? trafficAware,
          trafficDelaySeconds: selected.trafficDelaySeconds,
        }
      : { trafficAware }
  );

  return (
    <div className="tp-nav-dock">
      <div className="tp-glass mx-auto w-full max-w-lg rounded-[24px] p-3.5 shadow-2xl">
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand-teal">
              Driving route
            </p>
            <h2 className="truncate text-lg font-extrabold leading-tight">
              {destinationName}
            </h2>
            {trafficBadge && (
              <p className="mt-1 inline-flex rounded-full bg-emerald-400/15 px-2 py-0.5 text-[11px] font-bold text-emerald-200 ring-1 ring-emerald-300/30">
                {trafficBadge}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close route preview"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10"
          >
            <X size={18} strokeWidth={2} aria-hidden />
          </button>
        </div>

        {originApproximate && (
          <button
            type="button"
            onClick={onEnableGps}
            className="mb-2 w-full rounded-2xl bg-amber-300/15 px-3 py-2 text-left text-[12px] font-semibold text-amber-100 ring-1 ring-amber-300/40"
          >
            Route starts at the map center. Enable GPS for live guidance.
          </button>
        )}

        {loading && (
          <p className="px-1 py-3 text-sm text-zinc-300">Finding driving routes…</p>
        )}
        {error && !loading && (
          <p className="px-1 py-2 text-sm font-semibold text-red-300" role="alert">
            {error}
          </p>
        )}

        {routes.length > 0 && (
          <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
            {routes.map((route, index) => {
              const selected = route.id === selectedId;
              return (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => onSelect(route.id)}
                  aria-pressed={selected}
                  className={`min-w-[9.5rem] flex-1 rounded-2xl px-3 py-2.5 text-left ring-1 ${
                    selected
                      ? "bg-brand-teal text-zinc-950 ring-brand-teal-light"
                      : "bg-black/25 text-white ring-white/10"
                  }`}
                >
                  <span className="block text-[11px] font-bold uppercase tracking-wide opacity-80">
                    {index === 0 ? "Fastest" : `Option ${index + 1}`}
                  </span>
                  <span className="mt-0.5 block text-lg font-black leading-none">
                    {formatNavDuration(route.durationSeconds)}
                  </span>
                  <span className="mt-1 block text-[12px] font-semibold">
                    {formatNavDistance(route.distanceMeters)} ·{" "}
                    {formatEtaClock(now, route.durationSeconds)}
                  </span>
                  <span className="mt-1 block truncate text-[11px] font-medium opacity-80">
                    {route.summary}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {offlineReady && (
          <p
            data-testid="offline-ready"
            className="mb-2 px-1 text-[12px] font-semibold text-brand-teal"
          >
            Offline ready
          </p>
        )}

        {routeAlertCount > 0 && (
          <p className="mb-2 px-1 text-[12px] font-semibold text-amber-200">
            {routeAlertCount} trooper {routeAlertCount === 1 ? "alert" : "alerts"} along this route
          </p>
        )}

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <button
            type="button"
            data-testid="start-navigation"
            disabled={loading || routes.length === 0}
            onClick={onStart}
            className="rounded-2xl bg-brand-teal py-3.5 text-base font-extrabold text-zinc-950 disabled:opacity-50"
          >
            Start Navigation
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl bg-white/10 px-4 py-3.5 text-sm font-bold text-white"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
