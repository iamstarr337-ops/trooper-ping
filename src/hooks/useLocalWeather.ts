"use client";

import { useEffect, useRef, useState } from "react";
import { distanceKm } from "@/lib/geo";
import type { LocalWeather, WeatherResponse } from "@/lib/weather";

const REFRESH_MS = 10 * 60 * 1000;
const MOVE_REFRESH_KM = 10;
const MOVE_CHECK_MS = 15_000;

async function fetchWeather(
  lat: number,
  lng: number
): Promise<LocalWeather | null> {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
  });
  try {
    const res = await fetch(`/api/weather?${params.toString()}`);
    if (!res.ok) return null;
    const data = (await res.json()) as WeatherResponse;
    if (!data || data.available !== true) return null;
    if (!Number.isFinite(data.tempF) || !data.condition) return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Local NWS weather for the driver's GPS, falling back to the map center.
 * Refreshes every 10 minutes or after moving more than 10 km.
 */
export function useLocalWeather(
  origin: { lat: number; lng: number } | null
): LocalWeather | null {
  const [weather, setWeather] = useState<LocalWeather | null>(null);
  const originRef = useRef(origin);
  originRef.current = origin;
  const lastFetchRef = useRef<{ lat: number; lng: number; at: number } | null>(
    null
  );
  const seq = useRef(0);
  const hasOrigin = origin != null;
  const coarseLat = origin == null ? null : Math.round(origin.lat);
  const coarseLng = origin == null ? null : Math.round(origin.lng);

  useEffect(() => {
    if (!hasOrigin) {
      setWeather(null);
      lastFetchRef.current = null;
      return;
    }

    const loadIfNeeded = (force: boolean) => {
      const current = originRef.current;
      if (!current) return;
      const last = lastFetchRef.current;
      const movedFar =
        last != null &&
        distanceKm(last.lat, last.lng, current.lat, current.lng) >
          MOVE_REFRESH_KM;
      const stale = last == null || Date.now() - last.at >= REFRESH_MS;
      if (!force && !movedFar && !stale) return;

      const ticket = ++seq.current;
      const lat = current.lat;
      const lng = current.lng;
      void fetchWeather(lat, lng).then((next) => {
        if (ticket !== seq.current) return;
        lastFetchRef.current = { lat, lng, at: Date.now() };
        setWeather(next);
      });
    };

    loadIfNeeded(true);
    const refreshId = window.setInterval(() => loadIfNeeded(true), REFRESH_MS);
    const moveId = window.setInterval(() => loadIfNeeded(false), MOVE_CHECK_MS);
    return () => {
      window.clearInterval(refreshId);
      window.clearInterval(moveId);
      seq.current += 1;
    };
    // Restart when the fallback map center first yields to a GPS lock.
    // Fine-grained motion is handled by the move interval so GPS jitter
    // does not cancel in-flight lookups.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasOrigin, coarseLat, coarseLng]);

  return weather;
}
