"use client";

import { useEffect, useRef } from "react";

type WakeLockSentinelLike = {
  released: boolean;
  release: () => Promise<void>;
};

/**
 * Keep the screen awake during turn-by-turn navigation.
 * Re-acquires after the tab becomes visible again; no-ops when unsupported.
 */
export function useScreenWakeLock(active: boolean): void {
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    let cancelled = false;

    const release = async () => {
      const sentinel = sentinelRef.current;
      sentinelRef.current = null;
      if (!sentinel || sentinel.released) return;
      try {
        await sentinel.release();
      } catch {
        /* already released */
      }
    };

    const acquire = async () => {
      if (!active || cancelled) return;
      if (typeof navigator === "undefined") return;
      const wakeLock = navigator.wakeLock;
      if (!wakeLock?.request) return;
      if (document.visibilityState !== "visible") return;
      try {
        const sentinel = (await wakeLock.request(
          "screen"
        )) as WakeLockSentinelLike;
        if (cancelled || !active) {
          await sentinel.release().catch(() => undefined);
          return;
        }
        sentinelRef.current = sentinel;
      } catch {
        /* permission, battery saver, or unsupported */
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    };

    if (active) {
      void acquire();
      document.addEventListener("visibilitychange", onVisibility);
    } else {
      void release();
    }

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void release();
    };
  }, [active]);
}
