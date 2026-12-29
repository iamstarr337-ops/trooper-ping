"use client";

interface SpeedometerProps {
  mph: number | null;
  active: boolean;
  /** Horizontal GPS accuracy in meters, when known */
  accuracyM?: number | null;
  compact?: boolean;
  overLimit?: boolean;
}

/** Glanceable GPS speed readout (mph). Not a certified speedometer. */
export default function Speedometer({
  mph,
  active,
  accuracyM,
  compact = false,
  overLimit = false,
}: SpeedometerProps) {
  const has = mph != null && Number.isFinite(mph);
  const display = !has
    ? "—"
    : mph! < 10
      ? mph!.toFixed(1)
      : String(Math.round(mph!));

  const quality =
    accuracyM == null
      ? null
      : accuracyM <= 12
        ? "good"
        : accuracyM <= 30
          ? "ok"
          : "weak";

  if (compact) {
    return (
      <div
        className="pointer-events-none text-center"
        aria-live="polite"
        aria-label={
          !has
            ? "Speed unavailable"
            : overLimit
              ? `Current speed ${display} miles per hour, over the posted limit`
              : `Current speed ${display} miles per hour`
        }
      >
        <p
          className={`text-[22px] font-black tabular-nums leading-none ${
            overLimit
              ? "text-red-500"
              : active
                ? "text-brand-teal"
                : "text-zinc-200"
          }`}
        >
          {display}
        </p>
        <p
          className={`text-[9px] font-bold uppercase tracking-wider ${
            overLimit ? "text-red-400" : "text-brand-teal"
          }`}
        >
          mph
        </p>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none"
      aria-live="polite"
      aria-label={
        !has
          ? "Speed unavailable"
          : overLimit
            ? `Current speed ${display} miles per hour, over the posted limit`
            : `Current speed ${display} miles per hour`
      }
    >
      <div
        className={`tp-glass flex h-[78px] w-[78px] flex-col items-center justify-center rounded-[22px] ${
          active ? "ring-2 ring-brand-teal/35" : ""
        }`}
      >
        <span
          className={`text-[28px] font-black tabular-nums leading-none tracking-tight ${
            overLimit ? "text-red-500" : ""
          }`}
        >
          {display}
        </span>
        <span
          className={`mt-0.5 text-[10px] font-bold uppercase tracking-wider ${
            overLimit ? "text-red-400" : "text-brand-teal"
          }`}
        >
          mph
        </span>
      </div>
      <p className="mt-1 max-w-[6.5rem] text-center text-[9px] leading-tight text-zinc-400">
        {quality === "good" && "GPS lock · eyes on road"}
        {quality === "ok" && "GPS ok · eyes on road"}
        {quality === "weak" && "Weak GPS · eyes on road"}
        {quality == null && "GPS · eyes on road"}
      </p>
    </div>
  );
}
