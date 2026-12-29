"use client";

import { X } from "lucide-react";

interface GpsPromptCardProps {
  mode: "enable" | "blocked";
  onEnable?: () => void;
  onDismiss: () => void;
}

/** Compact first-visit GPS chip. Auto-hides once live tracking is active. */
export default function GpsPromptCard({
  mode,
  onEnable,
  onDismiss,
}: GpsPromptCardProps) {
  return (
    <div className="tp-gps-card tp-glass rounded-full px-2 py-1.5 shadow-xl">
      <div className="flex items-center gap-2">
        {mode === "enable" ? (
          <button
            type="button"
            onClick={onEnable}
            className="rounded-full bg-brand-teal px-3 py-1.5 text-[12px] font-extrabold text-zinc-950"
          >
            Enable Live GPS
          </button>
        ) : (
          <p className="min-w-0 flex-1 px-2 text-[11px] font-semibold leading-snug text-zinc-100">
            Location blocked · Settings → Safari → Location
          </p>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Not now"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-zinc-300"
        >
          <X size={16} strokeWidth={2} aria-hidden />
        </button>
      </div>
    </div>
  );
}
