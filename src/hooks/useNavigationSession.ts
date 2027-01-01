"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { distanceKm } from "@/lib/geo";
import { metersBetween } from "@/lib/gpsSpeed";
import {
  isInsideArrivalRadius,
  shouldAutoArrive,
} from "@/lib/navArrival";
import {
  cancelNavigationSpeech,
  speakNavigation,
  unlockAlertAudio,
} from "@/lib/alertAudio";
import { spokenLead } from "@/lib/navFormat";
import {
  evaluateNavProgress,
  prepareRoute,
  type NavProgress,
  type PreparedRoute,
} from "@/lib/navGeometry";
import type { NavProvider, NavRoute } from "@/lib/navigation";
import { withLaneVoice } from "@/lib/laneGuidance";
import { isBrowserOffline, readActiveTrip } from "@/lib/offlineStore";

export type NavPhase = "idle" | "preview" | "navigating" | "arrived";

export interface NavDestination {
  lat: number;
  lng: number;
  name: string;
}

const VOICE_KEY = "tp-nav-voice";
const REROUTE_MIN_MS = 12_000;
const PREVIEW_REFETCH_MS = 4_000;

function readNavVoice(): boolean {
  try {
    return window.localStorage.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
}

function writeNavVoice(enabled: boolean): void {
  try {
    window.localStorage.setItem(VOICE_KEY, enabled ? "on" : "off");
  } catch {
    /* private mode */
  }
}

export async function fetchNavRoutes(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): Promise<{
  routes: NavRoute[];
  provider: NavProvider;
  trafficAware: boolean;
  fromCache: boolean;
}> {
  const params = new URLSearchParams({
    fromLat: String(from.lat),
    fromLng: String(from.lng),
    toLat: String(to.lat),
    toLng: String(to.lng),
  });
  let res: Response;
  try {
    res = await fetch(`/api/navigation/route?${params.toString()}`);
  } catch {
    const saved = await readActiveTrip();
    if (
      saved &&
      Math.abs(saved.destination.lat - to.lat) < 0.002 &&
      Math.abs(saved.destination.lng - to.lng) < 0.002
    ) {
      return {
        routes: [saved.route],
        provider: saved.provider,
        trafficAware: saved.trafficAware,
        fromCache: true,
      };
    }
    throw new Error("Driving directions are temporarily unavailable.");
  }
  const data = (await res.json().catch(() => ({}))) as {
    routes?: NavRoute[];
    provider?: NavProvider;
    trafficAware?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    if (isBrowserOffline()) {
      const saved = await readActiveTrip();
      if (saved) {
        return {
          routes: [saved.route],
          provider: saved.provider,
          trafficAware: saved.trafficAware,
          fromCache: true,
        };
      }
    }
    throw new Error(
      data.message ||
        (data.error === "no_route"
          ? "No driving route found to that place."
          : "Driving directions are temporarily unavailable.")
    );
  }
  const routes = data.routes || [];
  if (routes.length === 0) {
    throw new Error("No driving route found to that place.");
  }
  return {
    routes,
    provider: data.provider === "mapbox" ? "mapbox" : "osrm",
    trafficAware: Boolean(data.trafficAware),
    fromCache: false,
  };
}

interface UseNavigationSessionArgs {
  userPos: { lat: number; lng: number } | null;
  mapCenter: { lat: number; lng: number };
  accuracyM: number | null;
  speedMps: number | null;
  /** Parent reads this from GPS callbacks that run between renders. */
  phaseRef: { current: NavPhase };
  /** Fired after a confirmed arrival, before the trip is cleared. */
  onArrived?: () => void;
}

export function useNavigationSession({
  userPos,
  mapCenter,
  accuracyM,
  speedMps,
  phaseRef,
  onArrived,
}: UseNavigationSessionArgs) {
  const [phase, setPhaseState] = useState<NavPhase>("idle");
  const [destination, setDestination] = useState<NavDestination | null>(null);
  const [routes, setRoutes] = useState<NavRoute[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceOn, setVoiceOn] = useState(true);
  const [overview, setOverviewState] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [rerouting, setRerouting] = useState(false);
  const [originApproximate, setOriginApproximate] = useState(false);
  const [fitToken, setFitToken] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [provider, setProvider] = useState<NavProvider>("osrm");
  const [trafficAware, setTrafficAware] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [routeFetchFailed, setRouteFetchFailed] = useState(false);

  const userPosRef = useRef(userPos);
  const mapCenterRef = useRef(mapCenter);
  const destinationRef = useRef(destination);
  const voiceOnRef = useRef(voiceOn);
  const accuracyRef = useRef(accuracyM);
  const requestedFrom = useRef<{ lat: number; lng: number } | null>(null);
  const lastFetchAt = useRef(0);
  const lastRerouteAt = useRef(0);
  const rerouteInFlight = useRef(false);
  const offCount = useRef(0);
  const spoken = useRef<Set<string>>(new Set());
  const arrivedSpoken = useRef(false);
  const arriveHits = useRef(0);
  const onArrivedRef = useRef(onArrived);
  onArrivedRef.current = onArrived;
  const seenFix = useRef<{ lat: number; lng: number } | null>(null);
  const speedRef = useRef(speedMps);
  speedRef.current = speedMps;
  const loadSeq = useRef(0);

  userPosRef.current = userPos;
  mapCenterRef.current = mapCenter;
  destinationRef.current = destination;
  voiceOnRef.current = voiceOn;
  accuracyRef.current = accuracyM;

  const setPhase = useCallback(
    (next: NavPhase) => {
      phaseRef.current = next;
      setPhaseState(next);
    },
    [phaseRef]
  );

  useEffect(() => {
    setVoiceOn(readNavVoice());
  }, []);

  const prepared = useMemo(() => routes.map(prepareRoute), [routes]);
  const selectedRoute: PreparedRoute | null =
    prepared.find((route) => route.id === selectedId) ?? prepared[0] ?? null;

  const progress: NavProgress | null = useMemo(() => {
    if ((phase !== "navigating" && phase !== "arrived") || !selectedRoute) {
      return null;
    }
    const start = selectedRoute.geometry.coordinates[0];
    const pos = userPos || {
      lng: start?.[0] ?? destination?.lng ?? 0,
      lat: start?.[1] ?? destination?.lat ?? 0,
    };
    return evaluateNavProgress(pos, selectedRoute, nowMs, speedMps);
  }, [phase, selectedRoute, userPos, nowMs, speedMps, destination]);

  const bumpFit = useCallback(() => {
    setFitToken((n) => n + 1);
  }, []);

  const load = useCallback(
    async (
      from: { lat: number; lng: number },
      dest: NavDestination,
      mode: "preview" | "reroute"
    ) => {
      const seq = ++loadSeq.current;
      lastFetchAt.current = Date.now();
      requestedFrom.current = from;
      if (mode === "preview") {
        setLoading(true);
        setError(null);
      }
      try {
        const next = await fetchNavRoutes(from, dest);
        if (seq !== loadSeq.current) return;
        setRoutes(next.routes);
        setProvider(next.provider);
        setTrafficAware(next.trafficAware);
        setFromCache(Boolean(next.fromCache));
        setRouteFetchFailed(Boolean(next.fromCache));
        setSelectedId((prev) => {
          if (mode === "reroute") return next.routes[0]?.id ?? null;
          if (prev && next.routes.some((route) => route.id === prev)) return prev;
          return next.routes[0]?.id ?? null;
        });
        spoken.current = new Set();
        offCount.current = 0;
        if (mode === "preview") bumpFit();
      } catch (err) {
        if (seq !== loadSeq.current) return;
        const message =
          err instanceof Error
            ? err.message
            : "Driving directions are temporarily unavailable.";
        setRouteFetchFailed(true);
        if (mode === "preview") {
          setRoutes([]);
          setSelectedId(null);
          setProvider("osrm");
          setTrafficAware(false);
          setFromCache(false);
          setError(message);
        }
      } finally {
        if (seq === loadSeq.current && mode === "preview") setLoading(false);
      }
    },
    [bumpFit]
  );

  const previewTo = useCallback(
    async (dest: NavDestination) => {
      setDestination(dest);
      setPhase("preview");
      setOverviewState(false);
      setStepsOpen(false);
      setRerouting(false);
      arrivedSpoken.current = false;
      arriveHits.current = 0;
      const gps = userPosRef.current;
      setOriginApproximate(!gps);
      await load(gps || mapCenterRef.current, dest, "preview");
    },
    [load, setPhase]
  );

  const refreshLiveRoute = useCallback(async (): Promise<boolean> => {
    const dest = destinationRef.current;
    const gps = userPosRef.current || mapCenterRef.current;
    if (!dest) return false;
    try {
      const next = await fetchNavRoutes(gps, dest);
      if (next.fromCache) {
        setFromCache(true);
        setRouteFetchFailed(true);
        return false;
      }
      setRoutes(next.routes);
      setProvider(next.provider);
      setTrafficAware(next.trafficAware);
      setFromCache(false);
      setRouteFetchFailed(false);
      setSelectedId((prev) => {
        if (prev && next.routes.some((route) => route.id === prev)) return prev;
        return next.routes[0]?.id ?? null;
      });
      return true;
    } catch {
      setRouteFetchFailed(true);
      return false;
    }
  }, []);

  const restoreSavedTrip = useCallback(
    (trip: {
      destination: NavDestination;
      route: NavRoute;
      provider: NavProvider;
      trafficAware: boolean;
      navigating: boolean;
    }) => {
      destinationRef.current = trip.destination;
      setDestination(trip.destination);
      setRoutes([trip.route]);
      setSelectedId(trip.route.id);
      setProvider(trip.provider);
      setTrafficAware(trip.trafficAware);
      setFromCache(true);
      setRouteFetchFailed(false);
      setError(null);
      setLoading(false);
      setOverviewState(false);
      setStepsOpen(false);
      spoken.current = new Set();
      arrivedSpoken.current = false;
      arriveHits.current = 0;
      offCount.current = 0;
      setPhase(trip.navigating ? "navigating" : "preview");
      bumpFit();
    },
    [bumpFit, setPhase]
  );

  const close = useCallback((opts?: { cancelSpeech?: boolean }) => {
    loadSeq.current += 1;
    if (opts?.cancelSpeech !== false) cancelNavigationSpeech();
    setPhase("idle");
    setDestination(null);
    setRoutes([]);
    setSelectedId(null);
    setLoading(false);
    setError(null);
    setOverviewState(false);
    setStepsOpen(false);
    setRerouting(false);
    setOriginApproximate(false);
    setProvider("osrm");
    setTrafficAware(false);
    setFromCache(false);
    setRouteFetchFailed(false);
    spoken.current = new Set();
    arrivedSpoken.current = false;
    arriveHits.current = 0;
    offCount.current = 0;
  }, [setPhase]);

  const start = useCallback(() => {
    if (!selectedRoute) return;
    unlockAlertAudio();
    setPhase("navigating");
    setOverviewState(false);
    setStepsOpen(false);
    spoken.current = new Set();
    arrivedSpoken.current = false;
    arriveHits.current = 0;
    offCount.current = 0;
    lastRerouteAt.current = 0;
    setNowMs(Date.now());
  }, [selectedRoute, setPhase]);

  const startTo = useCallback(
    async (dest: NavDestination) => {
      const gps = userPosRef.current;
      if (!gps) return false;
      setDestination(dest);
      setOverviewState(false);
      setStepsOpen(false);
      setRerouting(false);
      arrivedSpoken.current = false;
      arriveHits.current = 0;
      setOriginApproximate(false);
      setLoading(true);
      setError(null);
      const seq = ++loadSeq.current;
      try {
        const next = await fetchNavRoutes(gps, dest);
        if (seq !== loadSeq.current) return false;
        setRoutes(next.routes);
        setProvider(next.provider);
        setTrafficAware(next.trafficAware);
        setFromCache(Boolean(next.fromCache));
        setRouteFetchFailed(Boolean(next.fromCache));
        setSelectedId(next.routes[0]?.id ?? null);
        spoken.current = new Set();
        offCount.current = 0;
        lastRerouteAt.current = 0;
        unlockAlertAudio();
        setNowMs(Date.now());
        setPhase("navigating");
        return true;
      } catch (err) {
        if (seq !== loadSeq.current) return false;
        const message =
          err instanceof Error
            ? err.message
            : "Driving directions are temporarily unavailable.";
        setRoutes([]);
        setSelectedId(null);
        setError(message);
        setPhase("preview");
        return false;
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [setPhase]
  );

  const selectRoute = useCallback(
    (id: string) => {
      if (!routes.some((route) => route.id === id)) return;
      setSelectedId(id);
      bumpFit();
    },
    [routes, bumpFit]
  );

  const toggleVoice = useCallback(() => {
    unlockAlertAudio();
    setVoiceOn((prev) => {
      const next = !prev;
      writeNavVoice(next);
      if (!next) cancelNavigationSpeech();
      return next;
    });
  }, []);

  const setOverview = useCallback(
    (next: boolean) => {
      setOverviewState(next);
      if (next) bumpFit();
    },
    [bumpFit]
  );

  const toggleSteps = useCallback(() => {
    setStepsOpen((open) => !open);
  }, []);

  // Keep the ETA clock moving while a trip is on screen.
  useEffect(() => {
    if (phase !== "navigating" && phase !== "arrived") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  // First GPS fix, or a long move, refreshes the preview origin.
  useEffect(() => {
    if (phase !== "preview" || !destination || !userPos) return;
    const from = requestedFrom.current;
    if (!from) return;
    const movedKm = distanceKm(from.lat, from.lng, userPos.lat, userPos.lng);
    const should = originApproximate ? movedKm > 0.05 : movedKm > 0.5;
    if (!should) return;
    if (Date.now() - lastFetchAt.current < PREVIEW_REFETCH_MS) return;
    setOriginApproximate(false);
    void load(userPos, destination, "preview");
  }, [phase, destination, userPos, originApproximate, load]);

  useEffect(() => {
    if (phase !== "navigating" || !userPos || !selectedRoute) return;
    const sameFix =
      seenFix.current &&
      seenFix.current.lat === userPos.lat &&
      seenFix.current.lng === userPos.lng;
    seenFix.current = userPos;
    const snapshot = evaluateNavProgress(
      userPos,
      selectedRoute,
      Date.now(),
      speedRef.current
    );
    const dest = destinationRef.current;
    const destMeters = dest
      ? metersBetween(userPos.lat, userPos.lng, dest.lat, dest.lng)
      : Infinity;
    const lastStep = selectedRoute.steps[selectedRoute.steps.length - 1];
    const pastFinalStep =
      snapshot.step?.maneuverType === "arrive" ||
      snapshot.stepIndex >= selectedRoute.steps.length - 1 ||
      (lastStep?.maneuverType === "arrive" &&
        snapshot.distanceToManeuverMeters <= 60);
    const arrivalFix = {
      destMeters,
      remainingMeters: snapshot.remainingMeters,
      pastFinalStep: Boolean(pastFinalStep),
    };
    if (isInsideArrivalRadius(arrivalFix)) {
      arriveHits.current += 1;
      if (
        shouldAutoArrive({
          ...arrivalFix,
          consecutiveInside: arriveHits.current,
        })
      ) {
        if (!arrivedSpoken.current) {
          arrivedSpoken.current = true;
          if (voiceOnRef.current) speakNavigation("You have arrived");
        }
        onArrivedRef.current?.();
        setPhase("arrived");
        setOverviewState(false);
        return;
      }
      return;
    }
    arriveHits.current = 0;
    if (sameFix) return;

    if (snapshot.arrived) {
      arriveHits.current += 1;
      if (arriveHits.current >= 2) {
        if (!arrivedSpoken.current) {
          arrivedSpoken.current = true;
          if (voiceOnRef.current) speakNavigation("You have arrived");
        }
        onArrivedRef.current?.();
        setPhase("arrived");
        setOverviewState(false);
      }
      return;
    }

    if (!snapshot.offRoute) {
      offCount.current = 0;
      return;
    }
    const accuracy = accuracyRef.current;
    if (accuracy != null && accuracy > 65) return;
    offCount.current += 1;
    const due = Date.now() - lastRerouteAt.current >= REROUTE_MIN_MS;
    if (offCount.current < 2 || !due || !dest || rerouteInFlight.current) return;
    if (isBrowserOffline()) return;
    lastRerouteAt.current = Date.now();
    rerouteInFlight.current = true;
    setRerouting(true);
    if (voiceOnRef.current) speakNavigation("Rerouting");
    void load(userPos, dest, "reroute").finally(() => {
      rerouteInFlight.current = false;
      setRerouting(false);
    });
  }, [phase, userPos, selectedRoute, setPhase, load]);

  useEffect(() => {
    if (phase !== "navigating" || !progress?.step || !voiceOn) return;
    const step = progress.step;
    if (step.maneuverType === "arrive") {
      if (
        progress.distanceToManeuverMeters < 900 &&
        progress.distanceToManeuverMeters > 90 &&
        progress.approachMeters > 700
      ) {
        const key = `${selectedId}:${progress.stepIndex}:half`;
        if (!spoken.current.has(key)) {
          if (
            speakNavigation(
              `In half a mile, ${spokenLead(withLaneVoice(step.instruction, step.lanes))}`
            )
          ) {
            spoken.current.add(key);
          }
        }
      }
      return;
    }

    const keyBase = `${selectedId}:${progress.stepIndex}`;
    if (progress.distanceToManeuverMeters <= 90) {
      const key = `${keyBase}:now`;
      if (
        !spoken.current.has(key) &&
        speakNavigation(withLaneVoice(step.instruction, step.lanes))
      ) {
        spoken.current.add(key);
      }
      return;
    }
    if (
      progress.distanceToManeuverMeters < 900 &&
      progress.distanceToManeuverMeters > 220 &&
      progress.approachMeters > 700
    ) {
      const key = `${keyBase}:half`;
      if (
        !spoken.current.has(key) &&
        speakNavigation(
          `In half a mile, ${spokenLead(withLaneVoice(step.instruction, step.lanes))}`
        )
      ) {
        spoken.current.add(key);
      }
    }
  }, [phase, progress, voiceOn, selectedId]);

  return {
    phase,
    destination,
    routes,
    selectedRoute,
    selectedId: selectedRoute?.id ?? null,
    loading,
    error,
    voiceOn,
    overview,
    stepsOpen,
    rerouting,
    originApproximate,
    fitToken,
    progress,
    provider,
    trafficAware,
    fromCache,
    routeFetchFailed,
    previewTo,
    close,
    start,
    startTo,
    selectRoute,
    toggleVoice,
    setOverview,
    toggleSteps,
    restoreSavedTrip,
    refreshLiveRoute,
  };
}
