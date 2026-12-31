"use client";

import { useEffect, useRef, useState } from "react";

const STOP_MPH = 3;
const STOP_MS = 10_000;

/** True after speed stays below ~3 mph for 10 seconds, or speed is unknown. */
export function useStopped(speedMph: number | null): boolean {
  const [stopped, setStopped] = useState(true);
  const belowSince = useRef<number | null>(Date.now());

  useEffect(() => {
    const moving = speedMph != null && speedMph >= STOP_MPH;
    if (moving) {
      belowSince.current = null;
      setStopped(false);
      return;
    }
    if (belowSince.current == null) belowSince.current = Date.now();
    const elapsed = Date.now() - belowSince.current;
    if (elapsed >= STOP_MS || speedMph == null || speedMph < 0.5) {
      setStopped(true);
      return;
    }
    const id = window.setTimeout(() => setStopped(true), STOP_MS - elapsed);
    return () => window.clearTimeout(id);
  }, [speedMph]);

  return stopped;
}
