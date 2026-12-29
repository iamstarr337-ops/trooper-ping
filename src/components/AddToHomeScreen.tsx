"use client";

import { useCallback, useEffect, useState } from "react";
import { Share, X } from "lucide-react";

const DISMISS_KEY = "trooperping-a2hs-dismissed";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false;
  const mediaStandalone = window.matchMedia(
    "(display-mode: standalone)"
  ).matches;
  const iosStandalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mediaStandalone || iosStandalone;
}

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export default function AddToHomeScreen() {
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (isStandaloneDisplay() || wasDismissed()) {
      setReady(true);
      return;
    }

    setVisible(true);
    setReady(true);

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setGuideOpen(false);
      setVisible(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = useCallback(() => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* ignore quota / private mode */
    }
    setGuideOpen(false);
    setVisible(false);
  }, []);

  const handleAdd = useCallback(async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        setDeferredPrompt(null);
        if (choice.outcome === "accepted") {
          setVisible(false);
        }
      } catch {
        setGuideOpen(true);
      }
      return;
    }
    setGuideOpen(true);
  }, [deferredPrompt]);

  if (!ready || !visible) return null;

  return (
    <>
      <div className="pointer-events-auto flex w-full justify-center">
        <div className="tp-glass flex items-center gap-1 rounded-full py-1 pl-1.5 pr-1 shadow-lg">
          <button
            type="button"
            onClick={handleAdd}
            className="flex items-center gap-2 rounded-full py-0.5 pr-1.5 text-left"
          >
            <img
              src="/brand/logo.png"
              alt=""
              width={28}
              height={28}
              className="h-7 w-7 shrink-0 rounded-full object-cover ring-1 ring-amber-500/40"
            />
            <span className="whitespace-nowrap text-[11px] font-semibold text-zinc-100">
              Add to Home Screen
            </span>
          </button>
          <button
            type="button"
            aria-label="Dismiss Add to Home Screen"
            onClick={dismiss}
            className="flex h-6 w-6 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X size={14} strokeWidth={2} aria-hidden />
          </button>
        </div>
      </div>

      {guideOpen && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center pb-[env(safe-area-inset-bottom,0px)] pt-[env(safe-area-inset-top,0px)] sm:items-center">
          <button
            type="button"
            aria-label="Close add to Home Screen guide"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setGuideOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="a2hs-title"
            className="relative mx-3 mb-3 w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-6 text-zinc-100 shadow-2xl sm:mb-0"
          >
            <div className="mb-4 flex justify-center">
              <img
                src="/brand/logo.png"
                alt="TrooperPing"
                width={88}
                height={88}
                className="h-[88px] w-[88px] rounded-2xl object-cover ring-2 ring-amber-500/40 shadow-lg"
              />
            </div>
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-brand-teal">
                  TrooperPing
                </p>
                <h2
                  id="a2hs-title"
                  className="mt-1 text-xl font-extrabold tracking-tight"
                >
                  Add to Home Screen
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="flex h-8 w-8 items-center justify-center text-zinc-400 hover:text-white"
                aria-label="Close"
              >
                <X size={20} strokeWidth={2} aria-hidden />
              </button>
            </div>
            <p className="mb-4 text-sm leading-relaxed text-zinc-400">
              Install TrooperPing like an app so it opens full-screen from your
              Home Screen.
            </p>
            <ol className="mb-5 space-y-3">
              <li className="flex gap-3 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3.5 py-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-teal text-xs font-extrabold text-zinc-950">
                  1
                </span>
                <p className="text-sm leading-relaxed text-zinc-200">
                  Tap the <span className="font-bold text-white">Share</span>{" "}
                  button{" "}
                  <span className="inline-flex items-center rounded-md border border-zinc-600 bg-zinc-900 px-1.5 py-0.5 font-semibold text-brand-teal">
                    <Share size={14} strokeWidth={2} aria-hidden />
                  </span>{" "}
                  at the bottom of Safari.
                </p>
              </li>
              <li className="flex gap-3 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3.5 py-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-teal text-xs font-extrabold text-zinc-950">
                  2
                </span>
                <p className="text-sm leading-relaxed text-zinc-200">
                  Scroll down and tap{" "}
                  <span className="font-bold text-white">Add to Home Screen</span>
                  , then tap <span className="font-bold text-white">Add</span>.
                </p>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full rounded-xl bg-gradient-to-b from-brand-teal to-brand-teal-hover py-3 text-sm font-extrabold text-zinc-950 shadow-[0_8px_28px_rgb(var(--brand-teal-rgb)/0.4)]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
