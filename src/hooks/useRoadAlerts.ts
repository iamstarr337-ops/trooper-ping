"use client";

import { useEffect, useRef, useState } from "react";
import { encodeRouteParam } from "@/lib/roadAlertGeo";
import type { RoadAlert, RoadAlertsResponse } from "@/lib/roadAlertTypes";
import { readRecentAlerts, saveRecentAlerts } from "@/lib/offlineStore";
import { isRoadAlertExpired } from "@/lib/roadAlertExpiry";
import { shouldPopRoadAlert } from "@/lib/roadAlertPopup";

const POLL_MS = 60_000;
const SHOW_MS = 12_000;
const MIN_GAP_MS = 60_000;
const VOICE_KEY = "tp-road-alert-voice";

function readVoice(): boolean {
  try {
    return window.localStorage.getItem(VOICE_KEY) === "on";
  } catch {
    return false;
  }
}

function writeVoice(enabled: boolean): void {
  try {
    window.localStorage.setItem(VOICE_KEY, enabled ? "on" : "off");
  } catch {
    /* private mode */
  }
}

function speakAlert(text: string): void {
  try {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  } catch {
    /* blocked */
  }
}

async function fetchAlerts(opts: {
  lat: number;
  lng: number;
  destLat?: number | null;
  destLng?: number | null;
  route?: [number, number][];
}): Promise<RoadAlert[]> {
  const params = new URLSearchParams({
    lat: String(opts.lat),
    lng: String(opts.lng),
  });
  if (opts.destLat != null && opts.destLng != null) {
    params.set("destLat", String(opts.destLat));
    params.set("destLng", String(opts.destLng));
  }
  if (opts.route && opts.route.length >= 2) {
    params.set("route", encodeRouteParam(opts.route));
  }
  try {
    const res = await fetch(`/api/road-alerts?${params.toString()}`);
    if (!res.ok) {
      return ((await readRecentAlerts()) || []).filter(
        (alert) => !isRoadAlertExpired(alert)
      );
    }
    const data = (await res.json()) as RoadAlertsResponse;
    const alerts = Array.isArray(data.alerts) ? data.alerts : [];
    const live = alerts.filter((alert) => !isRoadAlertExpired(alert));
    void saveRecentAlerts(live);
    return live;
  } catch {
    return ((await readRecentAlerts()) || []).filter(
      (alert) => !isRoadAlertExpired(alert)
    );
  }
}

export function useRoadAlerts(opts: {
  enabled: boolean;
  origin: { lat: number; lng: number } | null;
  destination: { lat: number; lng: number } | null;
  route: [number, number][] | null;
  blocked: boolean;
  driving: boolean;
  phase: "idle" | "preview" | "navigating" | "arrived";
  speedMph: number | null;
  stopped: boolean;
  headingDeg: number | null;
}) {
  const [alert, setAlert] = useState<RoadAlert | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const seenRef = useRef<Set<string>>(new Set());
  const lastShownAt = useRef(0);
  const queueRef = useRef<RoadAlert[]>([]);
  const voiceRef = useRef(false);
  const originRef = useRef(opts.origin);
  const destRef = useRef(opts.destination);
  const routeRef = useRef(opts.route);
  const popupRef = useRef(opts);
  originRef.current = opts.origin;
  destRef.current = opts.destination;
  routeRef.current = opts.route;
  popupRef.current = opts;
  voiceRef.current = voiceEnabled;
  const routeKey =
    opts.route && opts.route.length >= 2 ? encodeRouteParam(opts.route) : "";

  useEffect(() => {
    setVoiceEnabled(readVoice());
  }, []);

  useEffect(() => {
    if (!opts.enabled || !opts.origin) {
      setAlert(null);
      return;
    }

    let cancelled = false;
    const load = async () => {
      const origin = originRef.current;
      if (!origin) return;
      const dest = destRef.current;
      const next = await fetchAlerts({
        lat: origin.lat,
        lng: origin.lng,
        destLat: dest?.lat ?? null,
        destLng: dest?.lng ?? null,
        route: routeRef.current || undefined,
      });
      if (cancelled) return;
      const popup = popupRef.current;
      const fresh = next.filter(
        (item) =>
          shouldPopRoadAlert({
            phase: popup.phase,
            speedMph: popup.speedMph,
            stopped: popup.stopped,
            driver: originRef.current,
            headingDeg: popup.headingDeg,
            route: routeRef.current,
            alert: item,
          }) && !seenRef.current.has(item.id)
      );
      queueRef.current = [...queueRef.current, ...fresh].filter(
        (item, index, all) => all.findIndex((row) => row.id === item.id) === index
      );
    };

    void load();
    const id = window.setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
    // Origin is read from a ref so GPS jitter does not restart polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    opts.enabled,
    opts.origin?.lat,
    opts.origin?.lng,
    opts.destination?.lat,
    opts.destination?.lng,
    routeKey,
  ]);

  useEffect(() => {
    if (!opts.enabled || opts.blocked || !opts.driving) {
      setAlert(null);
      return;
    }
    const tick = () => {
      if (alert) return;
      if (Date.now() - lastShownAt.current < MIN_GAP_MS) return;
      const next = queueRef.current.shift();
      if (!next) return;
      seenRef.current.add(next.id);
      lastShownAt.current = Date.now();
      setAlert(next);
      if (voiceRef.current) {
        const miles = next.distanceKm * 0.621371;
        const dist =
          miles < 0.2
            ? "nearby"
            : miles < 10
              ? `${miles.toFixed(1)} miles ahead`
              : `${Math.round(miles)} miles ahead`;
        speakAlert(`${next.title}. ${next.detail}. ${dist}.`);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [opts.enabled, opts.blocked, opts.driving, alert]);

  useEffect(() => {
    if (!alert) return;
    const id = window.setTimeout(() => setAlert(null), SHOW_MS);
    return () => window.clearTimeout(id);
  }, [alert]);

  const dismiss = () => {
    if (alert) seenRef.current.add(alert.id);
    setAlert(null);
  };

  const toggleVoice = () => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      writeVoice(next);
      if (!next) {
        try {
          window.speechSynthesis?.cancel();
        } catch {
          /* ignore */
        }
      }
      return next;
    });
  };

  return { alert, voiceEnabled, toggleVoice, dismiss };
}
