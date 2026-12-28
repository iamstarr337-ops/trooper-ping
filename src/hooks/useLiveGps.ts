"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearGpsGrantedFlag,
  GPS_WATCH_OPTIONS,
  isPermissionDenied,
  isStaleGpsFix,
  normalizeGpsTimestamp,
  readGpsPromptDismissed,
  resolveGpsStartup,
  writeGpsGrantedFlag,
  writeGpsPromptDismissed,
  type GpsPhase,
} from "@/lib/gpsAccess";

export type LiveGpsFix = {
  latitude: number;
  longitude: number;
  speedMs: number | null;
  accuracy: number | null;
  heading: number | null;
  timestamp: number;
};

type CapacitorWindow = Window & {
  Capacitor?: { isNativePlatform?: () => boolean };
};

function finiteOrNull(value: number | null | undefined): number | null {
  if (value == null || Number.isNaN(value)) return null;
  return value;
}

function headingOrNull(value: number | null | undefined): number | null {
  if (value == null || Number.isNaN(value) || value < 0) return null;
  return value;
}

function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as CapacitorWindow).Capacitor?.isNativePlatform?.());
}

/**
 * One high-accuracy watch for the page.
 * Auto-starts only when permission is already granted or a previous fix
 * was remembered. `start` is synchronous on the web so a tap can satisfy
 * the browser's user-gesture rule.
 */
export function useLiveGps(onFix: (fix: LiveGpsFix) => void) {
  const onFixRef = useRef(onFix);
  onFixRef.current = onFix;

  const [phase, setPhase] = useState<GpsPhase>("checking");
  const [tracking, setTracking] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const watchRef = useRef<number | string | null>(null);
  const nativeRef = useRef(false);
  const startingNativeRef = useRef(false);
  const lastAcceptedRef = useRef<number | null>(null);
  const disposedRef = useRef(false);
  const generationRef = useRef(0);

  const stopWatch = useCallback(() => {
    const id = watchRef.current;
    watchRef.current = null;
    startingNativeRef.current = false;
    if (id == null) return;
    if (nativeRef.current && typeof id === "string") {
      void import("@capacitor/geolocation")
        .then(({ Geolocation }) => Geolocation.clearWatch({ id }))
        .catch(() => undefined);
      return;
    }
    if (typeof id === "number" && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(id);
    }
  }, []);

  const handleFix = useCallback((raw: LiveGpsFix) => {
    if (disposedRef.current) return;
    if (
      !Number.isFinite(raw.latitude) ||
      !Number.isFinite(raw.longitude) ||
      Math.abs(raw.latitude) > 90 ||
      Math.abs(raw.longitude) > 180
    ) {
      return;
    }
    const now = Date.now();
    const timestamp = normalizeGpsTimestamp(raw.timestamp, now);
    if (isStaleGpsFix(timestamp, now, lastAcceptedRef.current)) return;
    lastAcceptedRef.current = timestamp;
    writeGpsGrantedFlag();
    setPhase("granted");
    setTracking(true);
    onFixRef.current({ ...raw, timestamp });
  }, []);

  const handleError = useCallback(
    (err: unknown) => {
      if (disposedRef.current) return;
      if (!isPermissionDenied(err)) return;
      clearGpsGrantedFlag();
      stopWatch();
      setTracking(false);
      setPhase("denied");
    },
    [stopWatch]
  );

  const watchWeb = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setPhase("unsupported");
      setTracking(false);
      return false;
    }
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        handleFix({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          speedMs: finiteOrNull(pos.coords.speed),
          accuracy: finiteOrNull(pos.coords.accuracy),
          heading: headingOrNull(pos.coords.heading),
          timestamp: pos.timestamp,
        });
      },
      (error) => handleError(error),
      GPS_WATCH_OPTIONS
    );
    setTracking(true);
    return true;
  }, [handleError, handleFix]);

  const start = useCallback(() => {
    if (watchRef.current != null || startingNativeRef.current) {
      setTracking(true);
      return true;
    }

    if (isNativeApp()) {
      nativeRef.current = true;
      startingNativeRef.current = true;
      setTracking(true);
      const generation = generationRef.current;
      void import("@capacitor/geolocation")
        .then(async ({ Geolocation }) => {
          if (
            disposedRef.current ||
            generation !== generationRef.current ||
            watchRef.current != null
          ) {
            startingNativeRef.current = false;
            return;
          }
          const id = await Geolocation.watchPosition(GPS_WATCH_OPTIONS, (pos, err) => {
            if (generation !== generationRef.current) return;
            if (err || !pos) {
              if (err) handleError(err);
              return;
            }
            handleFix({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              speedMs: finiteOrNull(pos.coords.speed),
              accuracy: finiteOrNull(pos.coords.accuracy),
              heading: headingOrNull(pos.coords.heading),
              timestamp: pos.timestamp,
            });
          });
          if (disposedRef.current || generation !== generationRef.current) {
            void Geolocation.clearWatch({ id });
            startingNativeRef.current = false;
            return;
          }
          watchRef.current = id;
          startingNativeRef.current = false;
        })
        .catch(() => {
          startingNativeRef.current = false;
          nativeRef.current = false;
          if (disposedRef.current || watchRef.current != null) return;
          watchWeb();
        });
      return true;
    }

    return watchWeb();
  }, [handleError, handleFix, watchWeb]);

  const startRef = useRef(start);
  startRef.current = start;

  useEffect(() => {
    const generation = generationRef.current;
    disposedRef.current = false;
    setDismissed(readGpsPromptDismissed());
    let cancelled = false;
    void (async () => {
      const decision = await resolveGpsStartup();
      if (cancelled || disposedRef.current || generation !== generationRef.current) return;
      if (watchRef.current != null || startingNativeRef.current) return;
      setPhase(decision.phase);
      if (decision.autoStart) startRef.current();
    })();
    return () => {
      cancelled = true;
      generationRef.current += 1;
      disposedRef.current = true;
      stopWatch();
    };
  }, [stopWatch]);

  const dismissPrompt = useCallback(() => {
    writeGpsPromptDismissed();
    setDismissed(true);
  }, []);

  return { phase, tracking, dismissed, start, dismissPrompt };
}
