"use client";

interface GpsPromptCardProps {
  mode: "enable" | "blocked";
  onEnable?: () => void;
  onDismiss: () => void;
}

/** Floating GPS card. Sits over the map and leaves the sheet and controls free. */
export default function GpsPromptCard({
  mode,
  onEnable,
  onDismiss,
}: GpsPromptCardProps) {
  return (
    <div className="tp-gps-card tp-glass rounded-2xl p-3 shadow-xl">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {mode === "enable" ? (
            <>
              <p className="text-sm font-extrabold leading-tight">Live GPS</p>
              <p className="mt-1 text-[12px] leading-snug text-zinc-300">
                Centers the map on your drive, with live speed, compass follow,
                and nearby DOT cameras.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-extrabold leading-tight">
                Location is blocked
              </p>
              <p className="mt-1 text-[12px] leading-snug text-zinc-300">
                iPhone: Settings → Safari → Location → Allow. Other browsers:
                tap the lock icon and set Location to Allow.
              </p>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Not now"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm leading-none text-zinc-300"
        >
          ×
        </button>
      </div>
      {mode === "enable" && (
        <button
          type="button"
          onClick={onEnable}
          className="mt-2.5 w-full rounded-xl bg-sky-400 py-2.5 text-sm font-extrabold text-zinc-950"
        >
          Enable Live GPS
        </button>
      )}
    </div>
  );
}
