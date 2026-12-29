"use client";

import { useEffect, useRef, useState } from "react";
import { playSpeedLimitChime } from "@/lib/speedLimitChime";
import { isOverPostedLimit, OVER_LIMIT_HOLD_MS } from "@/lib/speedLimit";

interface UseOverLimitWarningArgs {
  speedMph: number | null;
  limitMph: number | null;
  extraMuted?: boolean;
}

/**
 * True after speed stays more than 5 mph over the posted limit for 3 seconds.
 * Plays a single soft chime on the rising edge.
 */
export function useOverLimitWarning({
  speedMph,
  limitMph,
  extraMuted = false,
}: UseOverLimitWarningArgs): boolean {
  const [overLimit, setOverLimit] = useState(false);
  const overSince = useRef<number | null>(null);
  const chimed = useRef(false);
  const extraMutedRef = useRef(extraMuted);
  extraMutedRef.current = extraMuted;

  useEffect(() => {
    const tick = () => {
      if (!isOverPostedLimit(speedMph, limitMph)) {
        overSince.current = null;
        chimed.current = false;
        setOverLimit(false);
        return;
      }
      const now = Date.now();
      if (overSince.current == null) overSince.current = now;
      if (now - overSince.current < OVER_LIMIT_HOLD_MS) {
        setOverLimit(false);
        return;
      }
      setOverLimit(true);
      if (!chimed.current) {
        chimed.current = true;
        void playSpeedLimitChime(() => extraMutedRef.current);
      }
    };

    tick();
    if (!isOverPostedLimit(speedMph, limitMph)) return;
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [speedMph, limitMph]);

  return overLimit;
}
