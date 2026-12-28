"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  invokeIosMotionPermissionRequests,
  needsIosMotionPermission,
  readCompassPermission,
  writeCompassPermission,
} from "@/lib/compassAccess";

type PermissionState = "unknown" | "needed" | "granted" | "denied" | "unsupported";

const FIRST_GESTURE_EVENTS = [
  "pointerup",
  "touchend",
  "click",
  "keydown",
] as const;

const FIRST_GESTURE_OPTS: AddEventListenerOptions = { capture: true };

function headingFromOrientation(event: DeviceOrientationEvent): number | null {
  const webkit = (
    event as DeviceOrientationEvent & { webkitCompassHeading?: number }
  ).webkitCompassHeading;
  if (typeof webkit === "number" && Number.isFinite(webkit)) {
    return (webkit + 360) % 360;
  }
  if (typeof event.alpha === "number" && Number.isFinite(event.alpha)) {
    return (360 - event.alpha + 360) % 360;
  }
  return null;
}

export function useCompass(geoHeading: number | null) {
  const [compassHeading, setCompassHeading] = useState<number | null>(null);
  const [permission, setPermission] = useState<PermissionState>("unknown");
  const listeningRef = useRef(false);
  const inflightRef = useRef<Promise<boolean> | null>(null);
  const requestPermissionRef = useRef<() => Promise<boolean>>(async () => false);

  const onOrientation = useCallback((event: DeviceOrientationEvent) => {
    const next = headingFromOrientation(event);
    if (next == null) return;
    setCompassHeading(next);
  }, []);

  const stopListening = useCallback(() => {
    if (typeof window === "undefined") return;
    window.removeEventListener("deviceorientation", onOrientation, true);
    window.removeEventListener("deviceorientationabsolute", onOrientation, true);
    listeningRef.current = false;
  }, [onOrientation]);

  const startListening = useCallback(() => {
    if (listeningRef.current || typeof window === "undefined") return;
    listeningRef.current = true;
    window.addEventListener("deviceorientation", onOrientation, true);
    window.addEventListener(
      "deviceorientationabsolute",
      onOrientation,
      true
    );
  }, [onOrientation]);

  const requestPermission = useCallback((): Promise<boolean> => {
    if (inflightRef.current) return inflightRef.current;
    if (typeof window === "undefined") return Promise.resolve(false);

    // Call iOS permission APIs in this turn, before any await or Promise work.
    const iosRequests = needsIosMotionPermission()
      ? invokeIosMotionPermissionRequests()
      : null;

    const pending = (async () => {
      if (iosRequests) {
        const { orientation, motion } = iosRequests;
        try {
          const [orientationResult, motionResult] = await Promise.all([
            orientation ?? Promise.resolve("granted" as const),
            motion ?? Promise.resolve("granted" as const),
          ]);
          const granted =
            orientationResult === "granted" ||
            (orientation == null && motionResult === "granted");
          if (granted) {
            writeCompassPermission("granted");
            setPermission("granted");
            startListening();
            return true;
          }
          writeCompassPermission("denied");
          setPermission("denied");
          return false;
        } catch {
          writeCompassPermission("denied");
          setPermission("denied");
          return false;
        }
      }
      if ("DeviceOrientationEvent" in window) {
        writeCompassPermission("granted");
        setPermission("granted");
        startListening();
        return true;
      }
      setPermission("unsupported");
      return false;
    })();

    inflightRef.current = pending;
    void pending.finally(() => {
      if (inflightRef.current === pending) inflightRef.current = null;
    });
    return pending;
  }, [startListening]);

  requestPermissionRef.current = requestPermission;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("DeviceOrientationEvent" in window)) {
      setPermission("unsupported");
      return;
    }
    if (!needsIosMotionPermission()) {
      setPermission("granted");
      startListening();
      return () => {
        stopListening();
      };
    }

    const stored = readCompassPermission();
    if (stored === "denied") {
      setPermission("denied");
      return;
    }

    setPermission("needed");

    let detached = false;
    const detach = () => {
      if (detached) return;
      detached = true;
      for (const eventName of FIRST_GESTURE_EVENTS) {
        document.removeEventListener(
          eventName,
          onFirstGesture,
          FIRST_GESTURE_OPTS
        );
      }
    };

    const onFirstGesture = () => {
      detach();
      // Start the iOS permission calls in this gesture; do not block the tap.
      void requestPermissionRef.current();
    };

    for (const eventName of FIRST_GESTURE_EVENTS) {
      document.addEventListener(eventName, onFirstGesture, FIRST_GESTURE_OPTS);
    }

    return () => {
      detach();
      stopListening();
    };
  }, [startListening, stopListening]);

  const heading =
    compassHeading != null
      ? compassHeading
      : geoHeading != null && Number.isFinite(geoHeading)
        ? ((geoHeading % 360) + 360) % 360
        : null;

  return {
    heading,
    compassHeading,
    permission,
    requestPermission,
    supported: permission !== "unsupported",
  };
}
