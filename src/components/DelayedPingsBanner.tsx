"use client";

interface DelayedPingsBannerProps {
  onGoPro: () => void;
}

export default function DelayedPingsBanner({ onGoPro }: DelayedPingsBannerProps) {
  return (
    <div className="pointer-events-none absolute inset-x-0 z-30 flex justify-center px-3"
      style={{
        bottom:
          "calc(var(--tp-sheet-collapsed) + var(--tp-safe-bottom) + 108px)",
      }}
    >
      <button
        type="button"
        onClick={onGoPro}
        className="tp-glass pointer-events-auto max-w-md rounded-full px-3 py-1.5 text-center text-[11px] font-semibold leading-snug text-zinc-200 shadow-lg"
      >
        You&apos;re seeing reports 15+ min late — Go Pro for live alerts
      </button>
    </div>
  );
}
