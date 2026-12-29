"use client";

import { useEffect, useRef, useState } from "react";
import type { SocialProofStats } from "@/lib/socialProof";

const HEARTBEAT_MS = 60_000;
const STATS_REFRESH_MS = 30_000;

function roundCoarse(value: number): number {
  return Math.round(value * 100) / 100;
}

async function postPresence(lat: number, lng: number): Promise<void> {
  try {
    await fetch("/api/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        lat: roundCoarse(lat),
        lng: roundCoarse(lng),
      }),
    });
  } catch {
    // Presence is best-effort; the map still works without it.
  }
}

async function fetchStats(
  lat: number,
  lng: number
): Promise<SocialProofStats | null> {
  try {
    const res = await fetch(
      `/api/stats?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
      { credentials: "same-origin" }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<SocialProofStats>;
    const activeNearby = Number(data.activeNearby);
    const reportsLast7Days = Number(data.reportsLast7Days);
    const cameraStates = Number(data.cameraStates);
    if (
      !Number.isFinite(activeNearby) ||
      !Number.isFinite(reportsLast7Days) ||
      !Number.isFinite(cameraStates)
    ) {
      return null;
    }
    return {
      activeNearby: Math.max(0, Math.floor(activeNearby)),
      reportsLast7Days: Math.max(0, Math.floor(reportsLast7Days)),
      cameraStates: Math.max(0, Math.floor(cameraStates)),
    };
  } catch {
    return null;
  }
}

export function useSocialProof(opts: {
  userPos: { lat: number; lng: number } | null;
  statsPos: { lat: number; lng: number };
}): SocialProofStats | null {
  const { userPos, statsPos } = opts;
  const [stats, setStats] = useState<SocialProofStats | null>(null);
  const userPosRef = useRef(userPos);
  userPosRef.current = userPos;
  const statsPosRef = useRef(statsPos);
  statsPosRef.current = statsPos;
  const hasGps = userPos != null;

  useEffect(() => {
    const beat = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      const pos = userPosRef.current;
      if (!pos) return;
      void postPresence(pos.lat, pos.lng);
    };

    beat();
    const interval = window.setInterval(beat, HEARTBEAT_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") beat();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    const pos = userPosRef.current;
    if (!hasGps || !pos) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return;
    }
    void postPresence(pos.lat, pos.lng);
  }, [hasGps]);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      const pos = statsPosRef.current;
      const next = await fetchStats(pos.lat, pos.lng);
      if (!cancelled && next) setStats(next);
    };

    void load();
    const interval = window.setInterval(() => {
      void load();
    }, STATS_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [statsPos.lat, statsPos.lng]);

  return stats;
}
