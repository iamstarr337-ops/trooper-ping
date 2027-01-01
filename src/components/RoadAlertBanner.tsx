"use client";

import { useRef, useState } from "react";
import { Volume2, VolumeX, X } from "lucide-react";
import { alertDistanceLabel } from "@/lib/roadAlertGeo";
import type { RoadAlert } from "@/lib/roadAlertTypes";

interface RoadAlertBannerProps {
  alert: RoadAlert;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  onDismiss: () => void;
  inline?: boolean;
}

export default function RoadAlertBanner({
  alert,
  voiceEnabled,
  onToggleVoice,
  onDismiss,
  inline = false,
}: RoadAlertBannerProps) {
  const severe = alert.severity === "severe";
  const [expanded, setExpanded] = useState(false);
  const startX = useRef<number | null>(null);
  const startY = useRef<number | null>(null);

  const summary = [alert.title, alert.detail].filter(Boolean).join(" · ");

  return (
    <div
      className={inline ? "tp-road-alert-inline" : "tp-road-alert"}
      role="status"
      aria-live="polite"
      data-testid="road-alert"
    >
      <div
        className={`rounded-2xl border px-3 py-2 shadow-xl ${
          severe
            ? "border-brand-magenta/70 bg-[#1a0d18]"
            : "border-brand-teal/50 bg-[#0c1416]"
        }`}
        onPointerDown={(event) => {
          startX.current = event.clientX;
          startY.current = event.clientY;
        }}
        onPointerUp={(event) => {
          if (startX.current == null || startY.current == null) return;
          const dx = event.clientX - startX.current;
          const dy = event.clientY - startY.current;
          startX.current = null;
          startY.current = null;
          if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            onDismiss();
          }
        }}
      >
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={() => setExpanded((open) => !open)}
            className="min-w-0 flex-1 text-left"
            aria-expanded={expanded}
          >
            <span
              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                severe
                  ? "bg-brand-magenta text-zinc-950"
                  : "bg-brand-teal text-zinc-950"
              }`}
            >
              {alert.title}
            </span>
            <p
              className={`mt-1 text-[13px] font-bold leading-snug text-white ${
                expanded ? "" : "line-clamp-2"
              }`}
            >
              {expanded ? alert.detail : summary}
            </p>
            <p className="mt-0.5 truncate text-[11px] font-bold tabular-nums text-zinc-300">
              {alertDistanceLabel(alert.distanceKm)}
              {alert.road ? ` · ${alert.road}` : ""}
              {expanded ? ` · ${alert.source}` : ""}
            </p>
          </button>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onToggleVoice}
              aria-pressed={voiceEnabled}
              aria-label={
                voiceEnabled ? "Mute road alert voice" : "Unmute road alert voice"
              }
              className={`flex h-8 w-8 items-center justify-center rounded-full ${
                voiceEnabled
                  ? "bg-brand-teal text-zinc-950"
                  : "bg-white/10 text-white"
              }`}
            >
              {voiceEnabled ? (
                <Volume2 size={14} strokeWidth={2} aria-hidden />
              ) : (
                <VolumeX size={14} strokeWidth={2} aria-hidden />
              )}
            </button>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss road alert"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <X size={16} strokeWidth={2} aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
