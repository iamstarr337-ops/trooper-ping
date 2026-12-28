"use client";

import { useEffect } from "react";

/**
 * Track the iOS Safari virtual keyboard via visualViewport and expose the
 * covered height as `--tp-keyboard-inset` so sheets and action buttons stay
 * above the keyboard and the home-indicator pill.
 */
export function useKeyboardInset(): void {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;

    const apply = () => {
      if (!viewport) {
        root.style.setProperty("--tp-keyboard-inset", "0px");
        return;
      }
      const inset = Math.max(
        0,
        window.innerHeight - viewport.height - viewport.offsetTop
      );
      root.style.setProperty("--tp-keyboard-inset", `${Math.round(inset)}px`);
    };

    apply();
    viewport?.addEventListener("resize", apply);
    viewport?.addEventListener("scroll", apply);
    window.addEventListener("resize", apply);
    return () => {
      viewport?.removeEventListener("resize", apply);
      viewport?.removeEventListener("scroll", apply);
      window.removeEventListener("resize", apply);
      root.style.setProperty("--tp-keyboard-inset", "0px");
    };
  }, []);
}
