"use client";

import { useMemo, useState } from "react";
import { onboardingTrialCopy } from "@/lib/onboarding";

interface OnboardingFlowProps {
  trialDays: number;
  trialAlreadyUsed: boolean;
  onSkip: () => void;
  onEnableLocation: () => void;
  onMaybeLater: () => void;
}

const SCREENS = [
  {
    title: "Troopers and speed traps, mapped",
    body: "Community alerts on a real navigation map. See what other drivers just reported.",
  },
  {
    title: "Ping in one tap",
    body: "Tap the green Ping button. Reports fade out on their own. Thumbs up or down to confirm.",
  },
  {
    title: "Pro is live alerts",
    body: "Live pings plus voice warnings, $5.99/mo. The map stays free.",
  },
] as const;

export default function OnboardingFlow({
  trialDays,
  trialAlreadyUsed,
  onSkip,
  onEnableLocation,
  onMaybeLater,
}: OnboardingFlowProps) {
  const [index, setIndex] = useState(0);
  const [touchX, setTouchX] = useState<number | null>(null);
  const last = index === SCREENS.length - 1;
  const trialLine = useMemo(
    () => onboardingTrialCopy({ trialDays, trialAlreadyUsed }),
    [trialDays, trialAlreadyUsed]
  );
  const screen = SCREENS[index];

  function go(next: number) {
    setIndex(Math.max(0, Math.min(SCREENS.length - 1, next)));
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-zinc-950/80 px-3 pb-[calc(var(--tp-safe-bottom)+16px)] pt-[calc(var(--tp-safe-top)+16px)]">
      <div
        className="tp-glass w-full max-w-md rounded-[24px] p-5 shadow-2xl"
        onTouchStart={(event) => setTouchX(event.changedTouches[0]?.clientX ?? null)}
        onTouchEnd={(event) => {
          if (touchX == null) return;
          const dx = (event.changedTouches[0]?.clientX ?? touchX) - touchX;
          setTouchX(null);
          if (dx < -40) go(index + 1);
          if (dx > 40) go(index - 1);
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <p className="text-[11px] font-bold uppercase tracking-wider text-brand-teal">
            TrooperPing
          </p>
          <button
            type="button"
            onClick={onSkip}
            className="rounded-full px-2 py-1 text-[12px] font-bold text-zinc-300"
          >
            Skip
          </button>
        </div>
        <h2 className="text-xl font-extrabold tracking-tight">{screen.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-zinc-300">{screen.body}</p>
        {last && trialLine ? (
          <p className="mt-2 text-sm font-semibold text-brand-teal">{trialLine}</p>
        ) : null}
        <div className="mt-5 flex items-center justify-center gap-1.5">
          {SCREENS.map((item, i) => (
            <span
              key={item.title}
              className={`h-1.5 rounded-full ${
                i === index ? "w-5 bg-brand-teal" : "w-1.5 bg-white/25"
              }`}
            />
          ))}
        </div>
        {last ? (
          <div className="mt-5 space-y-2">
            <button
              type="button"
              onClick={onEnableLocation}
              className="w-full rounded-2xl bg-brand-teal py-3 text-sm font-extrabold text-zinc-950"
            >
              Enable location
            </button>
            <button
              type="button"
              onClick={onMaybeLater}
              className="w-full rounded-2xl bg-white/10 py-3 text-sm font-bold text-zinc-100"
            >
              Maybe later
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => go(index + 1)}
            className="mt-5 w-full rounded-2xl bg-brand-teal py-3 text-sm font-extrabold text-zinc-950"
          >
            Next
          </button>
        )}
      </div>
    </div>
  );
}
