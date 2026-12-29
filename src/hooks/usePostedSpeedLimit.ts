"use client";

import { useEffect, useRef, useState } from "react";
import { projectToPolyline, type PreparedRoute } from "@/lib/navGeometry";
import {
  IDLE_LOOKUP_MIN_INTERVAL_MS,
  IDLE_LOOKUP_MIN_MPH,
  speedLimitAtAlong,
  speedLimitGridKey,
} from "@/lib/speedLimit";

interface UsePostedSpeedLimitArgs {
  userPos: { lat: number; lng: number } | null;
  speedMph: number | null;
  navigating: boolean;
  arrived: boolean;
  route: PreparedRoute | null;
}

type OsmFetchResult =
  | { ok: true; mph: number | null }
  | { ok: false; retry: boolean };

async function fetchOsmLimit(
  lat: number,
  lng: number
): Promise<OsmFetchResult> {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
  });
  try {
    const res = await fetch(`/api/navigation/speed-limit?${params.toString()}`);
    if (res.status === 429) return { ok: false, retry: true };
    if (!res.ok) return { ok: false, retry: true };
    const data = (await res.json().catch(() => ({}))) as { mph?: unknown };
    if (data.mph == null) return { ok: true, mph: null };
    const mph = typeof data.mph === "number" ? data.mph : Number(data.mph);
    if (!Number.isFinite(mph) || mph <= 0) return { ok: true, mph: null };
    return { ok: true, mph: Math.round(mph) };
  } catch {
    return { ok: false, retry: true };
  }
}

/**
 * Posted limit for the current road.
 * Navigation prefers Mapbox route annotations; idle driving uses OSM.
 */
export function usePostedSpeedLimit({
  userPos,
  speedMph,
  navigating,
  arrived,
  route,
}: UsePostedSpeedLimitArgs): number | null {
  const [osmMph, setOsmMph] = useState<number | null>(null);
  const lastFetchAt = useRef(0);
  const fetchedGrid = useRef<string | null>(null);
  const currentGrid = useRef<string | null>(null);
  const seq = useRef(0);

  const routeLimits = route?.speedLimitMph;
  const hasRouteLimits = Boolean(routeLimits && routeLimits.length > 0);

  let routeMph: number | null = null;
  if (navigating && !arrived && userPos && route && hasRouteLimits) {
    const hit = projectToPolyline(
      userPos.lat,
      userPos.lng,
      route.geometry.coordinates,
      route.starts
    );
    routeMph = speedLimitAtAlong(routeLimits, route.starts, hit.alongMeters);
  }

  const useOsm =
    !arrived &&
    userPos != null &&
    (!navigating || !hasRouteLimits);

  useEffect(() => {
    if (!useOsm || !userPos) {
      seq.current += 1;
      setOsmMph(null);
      fetchedGrid.current = null;
      return;
    }

    const grid = speedLimitGridKey(userPos.lat, userPos.lng);
    currentGrid.current = grid;
    if (fetchedGrid.current && fetchedGrid.current !== grid) {
      setOsmMph(null);
    }

    const moving = speedMph != null && speedMph > IDLE_LOOKUP_MIN_MPH;
    if (!moving) return;
    if (fetchedGrid.current === grid) return;

    const now = Date.now();
    if (now - lastFetchAt.current < IDLE_LOOKUP_MIN_INTERVAL_MS) return;

    lastFetchAt.current = now;
    const ticket = ++seq.current;
    void fetchOsmLimit(userPos.lat, userPos.lng).then((result) => {
      if (ticket !== seq.current) return;
      if (currentGrid.current !== grid) return;
      if (!result.ok) {
        fetchedGrid.current = null;
        return;
      }
      fetchedGrid.current = grid;
      setOsmMph(result.mph);
    });
  }, [useOsm, userPos, speedMph]);

  if (arrived) return null;
  if (navigating && hasRouteLimits) return routeMph;
  return osmMph;
}
