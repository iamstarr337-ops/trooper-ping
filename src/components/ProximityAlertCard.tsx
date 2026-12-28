"use client";

import { alertBadge, alertTitle } from "@/lib/types";
import type { ProximityBanner } from "@/hooks/useProximityAlerts";
import type { PingVote } from "@/lib/types";
import { X } from "lucide-react";

interface ProximityAlertCardProps {
  banner: ProximityBanner;
  busy: boolean;
  onVote: (pinId: string, vote: PingVote) => void;
  onDismiss: (pinId: string) => void;
  /** Flow layout used while the maneuver banner owns the top of the screen. */
  inline?: boolean;
}

export default function ProximityAlertCard({
  banner,
  busy,
  onVote,
  onDismiss,
  inline = false,
}: ProximityAlertCardProps) {
  const speedCheck = banner.ping.type === "speed_check";
  const confirmations = banner.ping.confirmations || 0;

  return (
    <div
      className={inline ? "tp-alert-inline" : "tp-alert-card"}
      role="alert"
      aria-live="polite"
      data-testid="proximity-alert"
    >
      <div
        className={`rounded-[22px] border px-3 py-2.5 shadow-2xl ${
          speedCheck
            ? "border-amber-300/70 bg-[#1a1406]"
            : "border-orange-300/70 bg-[#1a0d08]"
        }`}
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <span
              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                speedCheck
                  ? "bg-amber-300 text-zinc-950"
                  : "bg-orange-400 text-zinc-950"
              }`}
            >
              {alertBadge(banner.ping.type)}
            </span>
            <p className="mt-1.5 text-[17px] font-extrabold leading-tight text-white">
              {alertTitle(banner.ping.type)}
            </p>
            <p
              data-testid="proximity-distance"
              className="mt-0.5 text-[22px] font-black tabular-nums leading-none text-white"
            >
              {banner.distanceLabel}
            </p>
            {banner.ping.note && (
              <p className="mt-1 truncate text-[12px] font-medium text-zinc-200">
                {banner.ping.note}
              </p>
            )}
            {confirmations > 0 && (
              <p className="mt-0.5 text-[11px] font-semibold text-emerald-200">
                Confirmed by {confirmations}{" "}
                {confirmations === 1 ? "driver" : "drivers"}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(banner.ping.id)}
            aria-label="Dismiss this alert for this drive"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white"
          >
            <X size={18} strokeWidth={2} aria-hidden />
          </button>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="alert-still-there"
            disabled={busy}
            onClick={() => onVote(banner.ping.id, "still")}
            className="min-h-11 rounded-xl bg-emerald-400 py-3 text-sm font-extrabold text-zinc-950 disabled:opacity-60"
          >
            Still There
          </button>
          <button
            type="button"
            data-testid="alert-gone"
            disabled={busy}
            onClick={() => onVote(banner.ping.id, "gone")}
            className="min-h-11 rounded-xl bg-white/10 py-3 text-sm font-extrabold text-white ring-1 ring-white/25 disabled:opacity-60"
          >
            Gone
          </button>
        </div>
      </div>
    </div>
  );
}
