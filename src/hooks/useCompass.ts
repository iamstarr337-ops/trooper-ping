"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type PermissionState = "unknown" | "needed" | "granted" | "denied" | "unsupported";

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

function needsIosPermission(): boolean {
  if (typeof window === "undefined") return false;
  const DOE = window.DeviceOrientationEvent as
    | (typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<"granted" | "denied">;
      })
    | undefined;
  return typeof DOE?.requestPermission === "function";
}

export function useCompass(geoHeading: number | null) {
  const [compassHeading, setCompassHeading] = useState<number | null>(null);
  const [permission, setPermission] = useState<PermissionState>("unknown");
  const listeningRef = useRef(false);

  const onOrientation = useCallback((event: DeviceOrientationEvent) => {
    const next = headingFromOrientation(event);
    if (next == null) return;
    setCompassHeading(next);
  }, []);

  const startListening = useCallback(() => {
    if (listeningRef.current || typeof window === "undefined") return;
    listeningRef.current = true;
    window.addEventListener("deviceorientation", onOrientation, true);
  }, [onOrientation]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("DeviceOrientationEvent" in window)) {
      setPermission("unsupported");
      return;
    }
    if (needsIosPermission()) {
      setPermission("needed");
      return;
    }
    setPermission("granted");
    startListening();
    return () => {
      window.removeEventListener("deviceorientation", onOrientation, true);
      listeningRef.current = false;
    };
  }, [onOrientation, startListening]);

  const requestPermission = useCallback(async () => {
    if (typeof window === "undefined") return false;
    const DOE = window.DeviceOrientationEvent as
      | (typeof DeviceOrientationEvent & {
          requestPermission?: () => Promise<"granted" | "denied">;
        })
      | undefined;
    if (typeof DOE?.requestPermission === "function") {
      try {
        const result = await DOE.requestPermission();
        if (result === "granted") {
          setPermission("granted");
          startListening();
          return true;
        }
        setPermission("denied");
        return false;
      } catch {
        setPermission("denied");
        return false;
      }
    }
    if ("DeviceOrientationEvent" in window) {
      setPermission("granted");
      startListening();
      return true;
    }
    setPermission("unsupported");
    return false;
  }, [startListening]);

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
