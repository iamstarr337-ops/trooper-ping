"use client";

import { useEffect, useRef, useState } from "react";
import {
  cancelProximityCallout,
  playProximityCallout,
  readVoiceAlertsEnabled,
  unlockAlertAudio,
  writeVoiceAlertsEnabled,
} from "@/lib/alertAudio";
import {
  calloutText,
  createProximityMemory,
  evaluateProximity,
  formatAlertDistance,
  type AlertStage,
} from "@/lib/proximity";
import type { Ping } from "@/lib/types";

/** Survives React remounts so one drive never re-announces the same pin. */
const driveMemory = createProximityMemory();

export interface ProximityBanner {
  ping: Ping;
  stage: AlertStage;
  distanceKm: number;
  distanceLabel: string;
}

interface UseProximityAlertsArgs {
  enabled: boolean;
  origin: { lat: number; lng: number } | null;
  headingDeg: number | null;
  pings: Ping[];
}

export function useProximityAlerts({
  enabled,
  origin,
  headingDeg,
  pings,
}: UseProximityAlertsArgs) {
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [banner, setBanner] = useState<ProximityBanner | null>(null);
  const [dismissTick, setDismissTick] = useState(0);
  const voiceEnabledRef = useRef(voiceEnabled);
  const stickyIdRef = useRef<string | null>(null);
  voiceEnabledRef.current = voiceEnabled;

  useEffect(() => {
    setVoiceEnabled(readVoiceAlertsEnabled());
  }, []);

  useEffect(() => {
    const unlock = () => unlockAlertAudio();
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("touchend", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("touchend", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    if (!enabled || !origin) {
      stickyIdRef.current = null;
      setBanner(null);
      return;
    }

    const decision = evaluateProximity(
      origin,
      headingDeg,
      pings,
      driveMemory,
      stickyIdRef.current
    );

    if (!decision.hit || !decision.stage) {
      stickyIdRef.current = null;
      setBanner(null);
      return;
    }

    stickyIdRef.current = decision.hit.ping.id;
    setBanner({
      ping: decision.hit.ping,
      stage: decision.stage,
      distanceKm: decision.hit.distanceKm,
      distanceLabel: formatAlertDistance(decision.hit.distanceKm),
    });

    if (decision.announce) {
      const text = calloutText(
        decision.hit.ping.type,
        decision.hit.distanceKm
      );
      void playProximityCallout(text, () => !voiceEnabledRef.current);
    }
  }, [enabled, origin, headingDeg, pings, dismissTick]);

  const toggleVoice = () => {
    unlockAlertAudio();
    setVoiceEnabled((prev) => {
      const next = !prev;
      writeVoiceAlertsEnabled(next);
      if (!next) cancelProximityCallout();
      return next;
    });
  };

  const dismissBanner = (pinId: string) => {
    driveMemory.dismissed.add(pinId);
    stickyIdRef.current = null;
    setDismissTick((n) => n + 1);
  };

  return {
    banner,
    voiceEnabled,
    toggleVoice,
    dismissBanner,
  };
}
