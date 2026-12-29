"use client";

import { Flame } from "lucide-react";
import type { HeatmapFilter } from "@/lib/heatmapShared";

const FILTERS: Array<[HeatmapFilter, string]> = [
  ["now", "Now"],
  ["weekday_nights", "Weekday nights"],
  ["weekends", "Weekends"],
  ["all", "All time"],
];

interface HeatmapLayersControlProps {
  enabled: boolean;
  loading: boolean;
  filter: HeatmapFilter;
  sparse: boolean;
  subscribed: boolean;
  onToggle: () => void;
  onFilter: (filter: HeatmapFilter) => void;
  onSubscribe: () => void;
}

export default function HeatmapLayersControl({
  enabled,
  loading,
  filter,
  sparse,
  subscribed,
  onToggle,
  onFilter,
  onSubscribe,
}: HeatmapLayersControlProps) {
  return (
    <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-400/20 text-rose-200">
          <Flame size={22} strokeWidth={2} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold">Trooper Hotspots</p>
          <p className="text-[12px] leading-snug text-zinc-400">
            {subscribed
              ? "Historical heat map of aggregated reports"
              : "Lite view is blurred and limited to zoom 11"}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggle}
          disabled={loading}
          className={`shrink-0 rounded-full px-3 py-2 text-[12px] font-extrabold ${
            enabled ? "bg-brand-teal text-zinc-950" : "bg-white/10 text-zinc-100"
          }`}
        >
          {loading ? "Loading…" : enabled ? "On" : "Off"}
        </button>
      </div>

      {enabled && (
        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onFilter(id)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                filter === id
                  ? "bg-white/20 text-white"
                  : "bg-white/10 text-zinc-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {enabled && sparse && (
        <p className="mt-2 rounded-2xl bg-white/10 px-3 py-2 text-center text-[12px] font-semibold text-amber-100">
          Not enough reports yet
        </p>
      )}

      {enabled && !subscribed && (
        <button
          type="button"
          onClick={onSubscribe}
          className="mt-2 w-full rounded-2xl bg-brand-magenta px-3 py-2 text-[12px] font-extrabold text-zinc-950"
        >
          Unlock full-detail hotspots with Pro
        </button>
      )}
    </section>
  );
}
