"use client";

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
  return (
    <div
      className={inline ? "tp-road-alert-inline" : "tp-road-alert"}
      role="status"
      aria-live="polite"
      data-testid="road-alert"
    >
      <div
        className={`rounded-[22px] border px-3.5 py-3 shadow-2xl ${
          severe
            ? "border-brand-magenta/70 bg-[#1a0d18]"
            : "border-brand-teal/50 bg-[#0c1416]"
        }`}
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <span
              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                severe
                  ? "bg-brand-magenta text-zinc-950"
                  : "bg-brand-teal text-zinc-950"
              }`}
            >
              {alert.title}
            </span>
            <p className="mt-1.5 text-[18px] font-extrabold leading-tight text-white">
              {alert.detail}
            </p>
            <p className="mt-1 text-[13px] font-bold tabular-nums text-zinc-200">
              {alertDistanceLabel(alert.distanceKm)}
              {alert.road ? ` · ${alert.road}` : ""}
              {` · ${alert.source}`}
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-1.5">
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss road alert"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <X size={18} strokeWidth={2} aria-hidden />
            </button>
            <button
              type="button"
              onClick={onToggleVoice}
              aria-pressed={voiceEnabled}
              aria-label={
                voiceEnabled ? "Mute road alert voice" : "Unmute road alert voice"
              }
              className={`flex h-9 w-9 items-center justify-center rounded-full ${
                voiceEnabled
                  ? "bg-brand-teal text-zinc-950"
                  : "bg-white/10 text-white"
              }`}
            >
              {voiceEnabled ? (
                <Volume2 size={16} strokeWidth={2} aria-hidden />
              ) : (
                <VolumeX size={16} strokeWidth={2} aria-hidden />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
