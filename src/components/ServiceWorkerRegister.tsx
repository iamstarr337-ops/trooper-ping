"use client";

import { useEffect, useState } from "react";

export const SW_UPDATE_EVENT = "tp-sw-update";

export default function ServiceWorkerRegister() {
  const [, setReady] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    let cancelled = false;

    const register = async () => {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
        if (cancelled) return;
        setReady(true);

        const promptIfWaiting = () => {
          if (reg.waiting) {
            window.dispatchEvent(new Event(SW_UPDATE_EVENT));
          }
        };
        promptIfWaiting();
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              window.dispatchEvent(new Event(SW_UPDATE_EVENT));
            }
          });
        });
        void reg.update();
      } catch {
        /* private mode or unsupported webview */
      }
    };

    void register();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void navigator.serviceWorker.getRegistration().then((reg) => reg?.update());
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return null;
}

export function activateWaitingWorker(): void {
  if (!("serviceWorker" in navigator)) {
    window.location.reload();
    return;
  }
  void navigator.serviceWorker.getRegistration().then((reg) => {
    if (reg?.waiting) {
      reg.waiting.postMessage({ type: "SKIP_WAITING" });
    }
    const reload = () => window.location.reload();
    navigator.serviceWorker.addEventListener("controllerchange", reload, {
      once: true,
    });
    window.setTimeout(reload, 1200);
  });
}
