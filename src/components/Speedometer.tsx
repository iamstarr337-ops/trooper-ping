"use client";

interface SpeedometerProps {
  mph: number | null;
  active: boolean;
  /** Horizontal GPS accuracy in meters, when known */
  accuracyM?: number | null;
}

/** Glanceable GPS speed readout (mph). Not a certified speedometer. */
export default function Speedometer({
  mph,
  active,
  accuracyM,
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

  return (
    <div
      className="pointer-events-none"
      aria-live="polite"
      aria-label={
        !has ? "Speed unavailable" : `Current speed ${display} miles per hour`
      }
    >
      <div
        className={`tp-glass flex h-[78px] w-[78px] flex-col items-center justify-center rounded-[22px] ${
          active ? "ring-2 ring-amber-400/35" : ""
        }`}
      >
        <span className="text-[28px] font-black tabular-nums leading-none tracking-tight">
          {display}
        </span>
        <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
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
