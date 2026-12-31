"use client";

import { X } from "lucide-react";

interface EarlyReporterBannerProps {
  remaining: number;
  onDismiss: () => void;
}

export default function EarlyReporterBanner({
  remaining,
  onDismiss,
}: EarlyReporterBannerProps) {
  return (
    <div className="mt-2 flex justify-center px-3">
      <div className="tp-glass pointer-events-auto flex max-w-[min(100%,24rem)] items-center gap-2 rounded-2xl py-1.5 pl-3 pr-1 shadow-lg">
        <p className="min-w-0 text-[11px] font-semibold leading-snug text-zinc-100">
          First 100 reporters get a 30-day Pro trial — card required, then
          $5.99/mo unless canceled
          <span className="font-bold text-brand-magenta">
            {" "}
            · {remaining} left
          </span>
        </p>
        <button
          type="button"
          aria-label="Dismiss early reporter offer"
          onClick={onDismiss}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-zinc-400"
        >
          <X size={14} strokeWidth={2} aria-hidden />
        </button>
      </div>
    </div>
  );
}
