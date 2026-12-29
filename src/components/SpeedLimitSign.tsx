"use client";

interface SpeedLimitSignProps {
  mph: number;
  compact?: boolean;
}

/** US MUTCD-style posted speed limit sign. Hidden by the parent when unknown. */
export default function SpeedLimitSign({
  mph,
  compact = false,
}: SpeedLimitSignProps) {
  const label = String(Math.round(mph));
  return (
    <div
      className={`pointer-events-none flex shrink-0 flex-col items-center justify-center rounded-[4px] border-2 border-zinc-950 bg-white text-zinc-950 shadow-md ${
        compact ? "h-[42px] w-[34px]" : "h-[48px] w-[38px]"
      }`}
      aria-label={`Posted speed limit ${label} miles per hour`}
    >
      <span
        className={`font-black uppercase leading-none tracking-tight ${
          compact ? "text-[6px]" : "text-[7px]"
        }`}
      >
        Speed
      </span>
      <span
        className={`font-black uppercase leading-none tracking-tight ${
          compact ? "text-[6px]" : "text-[7px]"
        }`}
      >
        Limit
      </span>
      <span
        className={`font-black tabular-nums leading-none ${
          compact ? "mt-[1px] text-[16px]" : "mt-[1px] text-[18px]"
        }`}
      >
        {label}
      </span>
    </div>
  );
}
