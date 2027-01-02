"use client";

import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Ping, DEFAULT_RADIUS_KM } from "@/lib/types";
import { estimateMph, type SpeedSample } from "@/lib/gpsSpeed";
import { useLiveGps, type LiveGpsFix } from "@/hooks/useLiveGps";
import GpsPromptCard from "./GpsPromptCard";
import PinDropCard from "./PinDropCard";
import ProximityAlertCard from "./ProximityAlertCard";
import { useProximityAlerts } from "@/hooks/useProximityAlerts";
import {
  useNavigationSession,
  fetchNavRoutes,
  type NavPhase,
} from "@/hooks/useNavigationSession";
import RoutePreviewCard from "./RoutePreviewCard";
import ManeuverBanner from "./ManeuverBanner";
import NavTripBar from "./NavTripBar";
import { pingsAlongRoute } from "@/lib/navGeometry";
import { formatTrafficBadge } from "@/lib/navFormat";
import {
  clearRecentDestinations,
  readRecentDestinations,
  rememberRecentDestination,
  type RecentDestination,
} from "@/lib/recentDestinations";
import { useScreenWakeLock } from "@/hooks/useScreenWakeLock";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import type { PingType, PingVote } from "@/lib/types";
import type { PinAnchor } from "./MapView";
import PaywallModal from "./PaywallModal";
import { useSocialProof } from "@/hooks/useSocialProof";
import { paywallSocialProofLine } from "@/lib/socialProof";
import {
  nearbyHeaderStatus,
  nearbyStatusDetail,
} from "@/lib/pingAccess";
import {
  readOnboardingDone,
  shouldShowOnboarding,
  writeOnboardingDone,
} from "@/lib/onboarding";
import type { EnforcementCamera } from "@/lib/enforcementCameras";
import OnboardingFlow from "./OnboardingFlow";
import DelayedPingsBanner from "./DelayedPingsBanner";
import FeatureCard from "./FeatureCard";
import PlaceCard, { type PlaceDriveInfo } from "./PlaceCard";
import StreetViewCard from "./StreetViewCard";
import MapSearchDock from "./MapSearchDock";
import LayersSheet, { type CameraStateFilter } from "./LayersSheet";
import type { Camera } from "@/lib/cameras/types";
import {
  CAMERA_COVERAGE_OVERVIEW,
  STATE_BOUNDS,
  isFarFromCameraStates,
} from "@/lib/cameras/types";
import type { CameraViewport } from "./MapView";
import {
  DEFAULT_MAP_STYLE,
  readStoredMapStyle,
  storeMapStyle,
  type MapStyleId,
} from "@/lib/mapStyles";
import {
  readStoredMapillaryCoverage,
  readStoredView3d,
  storeMapillaryCoverage,
  storeView3d,
} from "@/lib/mapScene";
import {
  fetchMapConfig,
  fetchStreetView,
  type StreetViewImage,
} from "@/lib/streetview";
import type { PlaceResult } from "@/lib/places";
import { placeNeedsNameLookup } from "@/lib/poiIcons";
import { distanceKm } from "@/lib/geo";
import { useCompass } from "@/hooks/useCompass";
import { usePostedSpeedLimit } from "@/hooks/usePostedSpeedLimit";
import { useOverLimitWarning } from "@/hooks/useOverLimitWarning";
import SpeedLimitSign from "./SpeedLimitSign";
import { LocateFixed, SlidersHorizontal } from "lucide-react";
import { useHeatmap } from "@/hooks/useHeatmap";
import type { HeatmapFilter } from "@/lib/heatmapShared";
import InviteFriendsCard from "./InviteFriendsCard";
import PhoneVerifyCard from "./PhoneVerifyCard";
import EarlyReporterBanner from "./EarlyReporterBanner";
import WeatherWidget from "./WeatherWidget";
import { useLocalWeather } from "@/hooks/useLocalWeather";
import RoadAlertBanner from "./RoadAlertBanner";
import LocalNewsCard, { LocalNewsButton } from "./LocalNewsCard";
import { useRoadAlerts } from "@/hooks/useRoadAlerts";
import { useOfflineNav } from "@/hooks/useOfflineNav";
import OfflineBanner from "./OfflineBanner";
import {
  clearActiveTrip,
  markActiveTripEnded,
  readRecentPings,
  saveRecentPings,
  touchActiveTrip,
} from "@/lib/offlineStore";
import {
  ARRIVED_HOLD_MS,
  shouldRestoreTrip,
  waitForLocation,
} from "@/lib/navArrival";
import { isBrowserOffline } from "@/lib/offlineStore";
import { shouldShowSavedRouteToast } from "@/lib/savedRouteToast";
import { useLocalNews } from "@/hooks/useLocalNews";
import { useStopped } from "@/hooks/useStopped";
import {
  bannerWasDismissed,
  dismissBanner,
  inviteUrlForCode,
  readStoredRef,
  shareInviteLink,
  storeRef,
} from "@/lib/inviteShare";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full flex items-center justify-center bg-zinc-950 text-brand-teal">
      Loading map…
    </div>
  ),
});

const AUSTIN = { lat: 30.2672, lng: -97.7431 };

export default function TrooperPingApp() {
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [center, setCenter] = useState(AUSTIN);
  const [flyTo, setFlyTo] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
  } | null>(null);
  const [pings, setPings] = useState<Ping[]>([]);
  const [nearbyCount, setNearbyCount] = useState(0);
  const [, setActiveCount] = useState(0);
  const [subscribed, setSubscribed] = useState(false);
  const [trustedReporter, setTrustedReporter] = useState(false);
  const [stripeSubscribed, setStripeSubscribed] = useState(false);
  const [grantExpiresAt, setGrantExpiresAt] = useState<string | null>(null);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [earlyReporterRemaining, setEarlyReporterRemaining] = useState(100);
  const [earlyBannerVisible, setEarlyBannerVisible] = useState(false);
  const [invitePromptOpen, setInvitePromptOpen] = useState(false);
  const [phoneVerifyOpen, setPhoneVerifyOpen] = useState(false);
  const phoneVerifyDismissedRef = useRef(false);
  const [trialDays, setTrialDays] = useState(7);
  const [trialAlreadyUsed, setTrialAlreadyUsed] = useState(false);
  const [meLoaded, setMeLoaded] = useState(false);
  const [heatmapEnabled, setHeatmapEnabled] = useState(false);
  const [heatmapFilter, setHeatmapFilter] = useState<HeatmapFilter>("all");
  const [pinDrop, setPinDrop] = useState(false);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [pinAnchor, setPinAnchor] = useState<PinAnchor | null>(null);
  const pinSeq = useRef(0);
  const pinDropRef = useRef(false);
  pinDropRef.current = pinDrop;
  const userPosRef = useRef(userPos);
  const centerRef = useRef(center);
  const subscribedRef = useRef(subscribed);
  const meLoadedRef = useRef(meLoaded);
  userPosRef.current = userPos;
  centerRef.current = center;
  subscribedRef.current = subscribed;
  meLoadedRef.current = meLoaded;
  const userPannedRef = useRef(false);
  const initialCenteredRef = useRef(false);
  const centerOnNextFixRef = useRef(false);
  const snapPinOnNextFixRef = useRef(false);
  const armRecoveryOnDenyRef = useRef(false);
  const didFetchGpsPingsRef = useRef(false);
  const lastSpeedSample = useRef<SpeedSample | null>(null);
  const smoothedMphRef = useRef<number | null>(null);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [recenterToken, setRecenterToken] = useState(0);
  const [gpsRecoveryOpen, setGpsRecoveryOpen] = useState(false);
  const [speedMph, setSpeedMph] = useState<number | null>(null);
  const [speedAccuracyM, setSpeedAccuracyM] = useState<number | null>(null);
  const [geoHeading, setGeoHeading] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("Finding nearby pings…");
  const [showCameras, setShowCameras] = useState(false);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [camerasLoading, setCamerasLoading] = useState(false);
  const [cameraCredits, setCameraCredits] = useState<string[]>([]);
  const [cameraStateFilter, setCameraStateFilter] =
    useState<CameraStateFilter>("all");
  const [mapStyle, setMapStyle] = useState<MapStyleId>(DEFAULT_MAP_STYLE);
  const [view3d, setView3d] = useState(false);
  const [mapillaryEnabled, setMapillaryEnabled] = useState(false);
  const [mapillaryToken, setMapillaryToken] = useState<string | null>(null);
  const [mapillaryCoverage, setMapillaryCoverage] = useState(false);
  const [streetSpot, setStreetSpot] = useState<{
    lat: number;
    lng: number;
    images: StreetViewImage[];
  } | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [followUser, setFollowUser] = useState(false);
  const [headingUp, setHeadingUp] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [navChromeOpen, setNavChromeOpen] = useState(false);
  const [selectedPing, setSelectedPing] = useState<Ping | null>(null);
  const [voteBusy, setVoteBusy] = useState(false);
  const [selectedCamera, setSelectedCamera] = useState<Camera | null>(null);
  const [selectedEnforcement, setSelectedEnforcement] =
    useState<EnforcementCamera | null>(null);
  const [showEnforcementCameras, setShowEnforcementCameras] = useState(true);
  const [enforcementCameras, setEnforcementCameras] = useState<
    EnforcementCamera[]
  >([]);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<PlaceResult | null>(null);
  const [placeDrive, setPlaceDrive] = useState<PlaceDriveInfo | null>(null);
  const [placeDriveLoading, setPlaceDriveLoading] = useState(false);
  const [placeDriveError, setPlaceDriveError] = useState<string | null>(null);
  const [placeNameLoading, setPlaceNameLoading] = useState(false);
  const pendingPlaceGo = useRef(false);
  const placeLookupId = useRef<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PlaceResult[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [searchRetry, setSearchRetry] = useState(0);
  const [recentDestinations, setRecentDestinations] = useState<
    RecentDestination[]
  >([]);
  const camerasFlewRef = useRef(false);
  const pingFetchGen = useRef(0);
  const cameraFetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCameraViewport = useRef<string>("");
  const lastEnforcementViewport = useRef<string>("");
  const enforcementFetchTimer = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const showEnforcementRef = useRef(true);
  showEnforcementRef.current = showEnforcementCameras;
  const showCamerasRef = useRef(false);
  showCamerasRef.current = showCameras;
  const cameraStateFilterRef = useRef<CameraStateFilter>("all");
  cameraStateFilterRef.current = cameraStateFilter;
  const navPhaseRef = useRef<NavPhase>("idle");
  const navLiveRef = useRef(false);

  const { heading, permission, requestPermission } = useCompass(geoHeading);
  useKeyboardInset();

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    setMapStyle(readStoredMapStyle());
    setView3d(readStoredView3d());
    setMapillaryCoverage(readStoredMapillaryCoverage());
    setRecentDestinations(readRecentDestinations());
    const controller = new AbortController();
    void fetchMapConfig(controller.signal)
      .then((config) => {
        if (controller.signal.aborted) return;
        setMapillaryEnabled(config.mapillaryEnabled);
        setMapillaryToken(config.mapillaryAccessToken);
        if (!config.mapillaryEnabled) setMapillaryCoverage(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setMapillaryEnabled(false);
        setMapillaryToken(null);
        setMapillaryCoverage(false);
      });
    return () => controller.abort();
  }, []);

  const toggleView3d = useCallback(() => {
    setView3d((prev) => {
      const next = !prev;
      storeView3d(next);
      return next;
    });
  }, []);

  const toggleMapillaryCoverage = useCallback(() => {
    setMapillaryCoverage((prev) => {
      const next = !prev;
      storeMapillaryCoverage(next);
      return next;
    });
  }, []);

  const applyMapStyle = useCallback((next: MapStyleId) => {
    setMapStyle(next);
    storeMapStyle(next);
  }, []);

  const fetchCameras = useCallback(
    async (viewport?: CameraViewport | null) => {
      setCamerasLoading(true);
      try {
        const params = new URLSearchParams();
        if (viewport) {
          params.set("minLat", viewport.minLat.toFixed(4));
          params.set("maxLat", viewport.maxLat.toFixed(4));
          params.set("minLng", viewport.minLng.toFixed(4));
          params.set("maxLng", viewport.maxLng.toFixed(4));
        } else {
          const pos = userPos || center;
          params.set("lat", String(pos.lat));
          params.set("lng", String(pos.lng));
          params.set("radiusKm", "80");
        }
        if (cameraStateFilterRef.current !== "all") {
          params.set("states", cameraStateFilterRef.current);
        }
        const res = await fetch(`/api/cameras?${params.toString()}`);
        if (!res.ok) throw new Error("cameras failed");
        const data = await res.json();
        setCameras(data.cameras || []);
        setCameraCredits(data.credits || []);
        const fetched = (data.statesFetched || []) as string[];
        const total = (data.cameras || []).length;
        showToast(
          fetched.length
            ? `Cameras · ${fetched.join("/")} · ${total}`
            : `Cameras · ${total}`
        );
        return data.cameras || [];
      } catch {
        showToast("Could not load cameras");
        return [] as Camera[];
      } finally {
        setCamerasLoading(false);
      }
    },
    [showToast, userPos, center]
  );

  const fetchEnforcementCameras = useCallback(async (viewport: CameraViewport) => {
    if (!showEnforcementRef.current) return;
    try {
      const params = new URLSearchParams({
        minLat: viewport.minLat.toFixed(4),
        maxLat: viewport.maxLat.toFixed(4),
        minLng: viewport.minLng.toFixed(4),
        maxLng: viewport.maxLng.toFixed(4),
      });
      const res = await fetch(`/api/enforcement-cameras?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setEnforcementCameras(Array.isArray(data.cameras) ? data.cameras : []);
    } catch {
      /* keep last good camera layer */
    }
  }, []);

  const onCameraViewport = useCallback(
    (viewport: CameraViewport) => {
      const key = [
        viewport.minLat.toFixed(2),
        viewport.maxLat.toFixed(2),
        viewport.minLng.toFixed(2),
        viewport.maxLng.toFixed(2),
      ].join(",");
      if (showCamerasRef.current && key !== lastCameraViewport.current) {
        if (cameraFetchTimer.current) clearTimeout(cameraFetchTimer.current);
        cameraFetchTimer.current = setTimeout(() => {
          lastCameraViewport.current = key;
          void fetchCameras(viewport);
        }, 280);
      }
      if (showEnforcementRef.current && key !== lastEnforcementViewport.current) {
        if (enforcementFetchTimer.current) {
          clearTimeout(enforcementFetchTimer.current);
        }
        enforcementFetchTimer.current = setTimeout(() => {
          lastEnforcementViewport.current = key;
          void fetchEnforcementCameras(viewport);
        }, 280);
      }
    },
    [fetchCameras, fetchEnforcementCameras]
  );

  const toggleCameras = useCallback(async () => {
    if (showCameras) {
      setShowCameras(false);
      lastCameraViewport.current = "";
      return;
    }
    setShowCameras(true);
    if (!camerasFlewRef.current) {
      const refPos = userPos || center;
      if (isFarFromCameraStates(refPos.lat, refPos.lng)) {
        setCenter({
          lat: CAMERA_COVERAGE_OVERVIEW.lat,
          lng: CAMERA_COVERAGE_OVERVIEW.lng,
        });
        setFlyTo({ ...CAMERA_COVERAGE_OVERVIEW });
        camerasFlewRef.current = true;
      }
    }
  }, [showCameras, userPos, center]);

  const applyCameraStateFilter = useCallback(
    (next: CameraStateFilter) => {
      cameraStateFilterRef.current = next;
      setCameraStateFilter(next);
      lastCameraViewport.current = "";
      if (next !== "all") {
        const bounds = STATE_BOUNDS[next];
        const lat = (bounds.minLat + bounds.maxLat) / 2;
        const lng = (bounds.minLng + bounds.maxLng) / 2;
        setFollowUser(false);
        setCenter({ lat, lng });
        setFlyTo({ lat, lng, zoom: 7 });
        if (!showCameras) setShowCameras(true);
      }
      if (showCameras || next !== "all") {
        void fetchCameras();
      }
    },
    [fetchCameras, showCameras]
  );

  const refreshMe = useCallback(async () => {
    try {
      const res = await fetch("/api/me");
      if (!res.ok) throw new Error("me failed");
      const data = await res.json();
      const isSub = Boolean(data.subscribed);
      setSubscribed(isSub);
      setTrustedReporter(Boolean(data.trustedReporter));
      setStripeSubscribed(Boolean(data.stripeSubscribed));
      setGrantExpiresAt(
        typeof data.grantExpiresAt === "string" ? data.grantExpiresAt : null
      );
      setInviteCode(typeof data.inviteCode === "string" ? data.inviteCode : null);
      if (Number.isFinite(data.earlyReporterRemaining)) {
        setEarlyReporterRemaining(Number(data.earlyReporterRemaining));
      }
      if (Number.isFinite(data.trialDays)) {
        setTrialDays(Number(data.trialDays));
      }
      setTrialAlreadyUsed(Boolean(data.trialAlreadyUsed));
      if (data.inviteVerificationNeeded && !phoneVerifyDismissedRef.current) {
        setPhoneVerifyOpen(true);
      }
      setMeLoaded(true);
      return isSub;
    } catch {
      setSubscribed(false);
      setTrustedReporter(false);
      setStripeSubscribed(false);
      setGrantExpiresAt(null);
      setMeLoaded(true);
      return false;
    }
  }, []);

  const fetchPings = useCallback(
    async (lat: number, lng: number, isSub?: boolean) => {
      const sub = isSub ?? subscribed;
      const gen = ++pingFetchGen.current;
      try {
        const res = await fetch(
          `/api/pings?lat=${lat}&lng=${lng}&radiusKm=${DEFAULT_RADIUS_KM}`
        );
        if (!res.ok) throw new Error("fetch failed");
        const data = await res.json();
        if (gen !== pingFetchGen.current) return;
        const nextNearby = Number(data.nearbyCount ?? data.count ?? 0) || 0;
        const nextActive = Number(data.activeCount ?? nextNearby) || 0;
        setNearbyCount(nextNearby);
        setActiveCount(nextActive);
        const nextPings = Array.isArray(data.pings) ? (data.pings as Ping[]) : [];
        setPings(nextPings);
        setStatus(nearbyStatusDetail(nextNearby));
        void saveRecentPings(nextPings, {
          nearbyCount: nextNearby,
          activeCount: nextActive,
          gated: !sub,
        });
      } catch {
        if (gen !== pingFetchGen.current) return;
        const saved = await readRecentPings();
        if (gen !== pingFetchGen.current) return;
        if (saved) {
          setNearbyCount(saved.nearbyCount);
          setActiveCount(saved.activeCount);
          setPings(saved.pings || []);
          setStatus(
            saved.nearbyCount > 0
              ? nearbyStatusDetail(saved.nearbyCount)
              : "No signal"
          );
          return;
        }
        setStatus("Could not load pings");
      }
    },
    [subscribed]
  );

  const onGpsFix = useCallback((fix: LiveGpsFix) => {
    const p = { lat: fix.latitude, lng: fix.longitude };
    userPosRef.current = p;
    setUserPos(p);
    if (fix.heading != null) setGeoHeading(fix.heading);

    const { mph, sample, source } = estimateMph({
      lat: fix.latitude,
      lng: fix.longitude,
      t: fix.timestamp,
      speedMs: fix.speedMs,
      accuracy: fix.accuracy,
      prev: lastSpeedSample.current,
      smoothedMph: smoothedMphRef.current,
    });
    if (source !== "hold") lastSpeedSample.current = sample;
    smoothedMphRef.current = mph;
    setSpeedMph(mph);
    setSpeedAccuracyM(sample.accuracy);

    if (snapPinOnNextFixRef.current && pinDropRef.current) {
      snapPinOnNextFixRef.current = false;
      pinSeq.current += 1;
      setPin(p);
      setPinAnchor({
        kind: "point",
        lat: p.lat,
        lng: p.lng,
        seq: pinSeq.current,
        minZoom: 15.5,
      });
    }

    const navPhase = navPhaseRef.current;
    const navHoldsCamera =
      navPhase === "preview" ||
      navPhase === "navigating" ||
      navPhase === "arrived";
    const shouldCenter =
      !pinDropRef.current &&
      !navHoldsCamera &&
      (centerOnNextFixRef.current ||
        (!initialCenteredRef.current && !userPannedRef.current));
    if (navHoldsCamera) {
      centerOnNextFixRef.current = false;
      initialCenteredRef.current = true;
    } else if (shouldCenter) {
      centerOnNextFixRef.current = false;
      initialCenteredRef.current = true;
      setCenter(p);
      setFlyTo({ lat: p.lat, lng: p.lng, zoom: 13 });
      setFollowUser(true);
    } else if (!initialCenteredRef.current) {
      initialCenteredRef.current = true;
    }

    if (meLoadedRef.current && !didFetchGpsPingsRef.current) {
      didFetchGpsPingsRef.current = true;
      void fetchPings(p.lat, p.lng, subscribedRef.current);
    }
  }, [fetchPings]);

  const gps = useLiveGps(onGpsFix);
  const travelHeading =
    speedMph != null && speedMph >= 5 && geoHeading != null
      ? geoHeading
      : heading;
  const alertPings = useMemo(
    () => (subscribed ? pings.filter((ping) => ping.alertReady !== false) : []),
    [subscribed, pings]
  );
  const proximity = useProximityAlerts({
    enabled: subscribed && gps.tracking && userPos != null,
    origin: userPos,
    headingDeg: travelHeading,
    pings: alertPings,
  });
  const heatmap = useHeatmap(heatmapEnabled, heatmapFilter);
  const persistGenRef = useRef(0);
  const arrivedEndRef = useRef(false);

  const nav = useNavigationSession({
    userPos,
    mapCenter: center,
    accuracyM: speedAccuracyM,
    speedMps: speedMph != null ? speedMph / 2.23693629 : null,
    phaseRef: navPhaseRef,
    onArrived: () => {
      arrivedEndRef.current = true;
      showToast("You've arrived");
    },
  });
  const navLive = nav.phase === "navigating" || nav.phase === "arrived";
  const navOpen = nav.phase !== "idle";
  const offlineNav = useOfflineNav();
  const persistTrip = offlineNav.persistTrip;
  const cacheRouteTiles = offlineNav.cacheRouteTiles;
  const restoreTrip = offlineNav.restoreTrip;
  const acceptRestoredTrip = offlineNav.acceptRestoredTrip;
  const restoreSavedTrip = nav.restoreSavedTrip;
  const refreshLiveRoute = nav.refreshLiveRoute;
  const closeNav = nav.close;
  const markLiveRoute = offlineNav.markLiveRoute;

  const discardSavedTrip = useCallback(async (arrived = false) => {
    persistGenRef.current += 1;
    await markActiveTripEnded(arrived);
    await clearActiveTrip();
  }, []);

  const finishingTripRef = useRef(false);
  const finishNavTrip = useCallback(
    async (arrived = false) => {
      if (finishingTripRef.current) return;
      finishingTripRef.current = true;
      try {
        await discardSavedTrip(arrived);
        closeNav();
        offlineNav.setUsingSavedRoute(false);
        offlineNav.setOfflineReady(false);
      } finally {
        finishingTripRef.current = false;
      }
    },
    [closeNav, discardSavedTrip, offlineNav]
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const trip = await restoreTrip();
      if (cancelled || !trip) return;
      if (
        !shouldRestoreTrip({
          savedAt: trip.savedAt,
          lastActiveAt: trip.lastActiveAt,
          ended: trip.ended,
          arrived: trip.arrived,
          destination: trip.destination,
          remainingMeters: trip.remainingMeters,
        })
      ) {
        await discardSavedTrip(Boolean(trip.arrived));
        return;
      }
      const pos = await waitForLocation(() => userPosRef.current);
      if (cancelled) return;
      if (
        !shouldRestoreTrip({
          savedAt: trip.savedAt,
          lastActiveAt: trip.lastActiveAt,
          ended: trip.ended,
          arrived: trip.arrived,
          destination: trip.destination,
          remainingMeters: trip.remainingMeters,
          currentPos: pos,
        })
      ) {
        await discardSavedTrip(true);
        return;
      }
      if (!offlineNav.offline && !trip.navigating) return;
      restoreSavedTrip({
        destination: trip.destination,
        route: trip.route,
        provider: trip.provider,
        trafficAware: trip.trafficAware,
        navigating: trip.navigating,
      });
      if (!isBrowserOffline()) {
        const refreshed = await refreshLiveRoute();
        if (cancelled) return;
        if (refreshed) {
          markLiveRoute();
          return;
        }
      }
      acceptRestoredTrip();
    })();
    return () => {
      cancelled = true;
    };
    // Restore once on boot so a dead-zone reload can resume the saved trip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedRouteKey = nav.selectedRoute
    ? `${nav.selectedId}:${nav.selectedRoute.distanceMeters}:${nav.selectedRoute.steps.length}`
    : "";
  const tripOrigin = userPosRef.current || centerRef.current;

  useEffect(() => {
    if (!nav.destination || !nav.selectedRoute) return;
    if (nav.phase === "idle") return;
    const gen = persistGenRef.current;
    void persistTrip({
      destination: nav.destination,
      origin: tripOrigin,
      route: nav.selectedRoute,
      provider: nav.provider,
      trafficAware: nav.trafficAware,
      navigating: nav.phase === "navigating",
      arrived: nav.phase === "arrived",
      remainingMeters: nav.progress?.remainingMeters ?? null,
    }).then(() => {
      if (gen !== persistGenRef.current) void clearActiveTrip();
    });
    if (nav.phase === "navigating") {
      void cacheRouteTiles(nav.selectedRoute);
    }
    // Persist when the chosen route or trip phase changes, not on every GPS tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    nav.destination,
    selectedRouteKey,
    nav.phase,
    nav.provider,
    nav.trafficAware,
    persistTrip,
    cacheRouteTiles,
  ]);

  useEffect(() => {
    if (nav.phase !== "navigating") return;
    const id = window.setInterval(() => {
      void touchActiveTrip();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [nav.phase]);

  const hadTripRef = useRef(false);
  const setOfflineReady = offlineNav.setOfflineReady;
  const setUsingSavedRoute = offlineNav.setUsingSavedRoute;
  useEffect(() => {
    if (nav.phase !== "idle") {
      hadTripRef.current = true;
      return;
    }
    if (!hadTripRef.current) return;
    hadTripRef.current = false;
    const arrived = arrivedEndRef.current;
    arrivedEndRef.current = false;
    void discardSavedTrip(arrived);
    setOfflineReady(false);
    setUsingSavedRoute(false);
  }, [nav.phase, discardSavedTrip, setOfflineReady, setUsingSavedRoute]);

  const finishNavTripRef = useRef(finishNavTrip);
  finishNavTripRef.current = finishNavTrip;
  useEffect(() => {
    if (nav.phase !== "arrived") return;
    const id = window.setTimeout(() => {
      void finishNavTripRef.current(true);
    }, ARRIVED_HOLD_MS);
    return () => window.clearTimeout(id);
  }, [nav.phase]);
  navLiveRef.current = navLive;
  useScreenWakeLock(nav.phase === "navigating");
  const postedLimitMph = usePostedSpeedLimit({
    userPos,
    speedMph,
    navigating: nav.phase === "navigating",
    arrived: nav.phase === "arrived",
    route: nav.selectedRoute,
  });
  const overLimit = useOverLimitWarning({
    speedMph,
    limitMph: postedLimitMph,
    extraMuted: navLive ? !nav.voiceOn : false,
  });
  const stopped = useStopped(speedMph);
  const [newsOpen, setNewsOpen] = useState(false);
  const newsAvailable = stopped && !pinDrop && !searchOpen && !layersOpen;
  const localNews = useLocalNews({
    enabled: newsAvailable && newsOpen,
    origin: userPos || center,
    destination:
      nav.destination && nav.phase !== "idle"
        ? { lat: nav.destination.lat, lng: nav.destination.lng }
        : null,
  });
  const driving =
    nav.phase === "navigating" &&
    !stopped &&
    speedMph != null &&
    speedMph >= 5 &&
    Boolean(nav.selectedRoute);
  const roadAlerts = useRoadAlerts({
    enabled: Boolean(userPos) && !pinDrop && driving,
    origin: userPos,
    destination:
      nav.destination && nav.phase === "navigating"
        ? { lat: nav.destination.lat, lng: nav.destination.lng }
        : null,
    route: nav.selectedRoute?.geometry.coordinates ?? null,
    blocked: Boolean(proximity.banner) || newsOpen,
    driving,
    phase: nav.phase,
    speedMph,
    stopped,
    headingDeg: travelHeading,
  });

  useEffect(() => {
    if (!newsAvailable) setNewsOpen(false);
  }, [newsAvailable]);

  const visibleCameras = useMemo(() => {
    if (cameraStateFilter === "all") return cameras;
    return cameras.filter((camera) => camera.state === cameraStateFilter);
  }, [cameras, cameraStateFilter]);

  useEffect(() => {
    setOnboardingOpen(
      shouldShowOnboarding({
        completed: readOnboardingDone(),
        navigating: false,
      })
    );
    try {
      if (window.localStorage.getItem("trooperping_enforcement_cameras") === "0") {
        setShowEnforcementCameras(false);
      }
    } catch {
      /* private mode */
    }
  }, []);

  const gpsTracking = gps.tracking;
  const dismissGpsPrompt = gps.dismissPrompt;
  useEffect(() => {
    if (gpsTracking) dismissGpsPrompt();
  }, [gpsTracking, dismissGpsPrompt]);

  // Complete Checkout return + load me
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const checkout = params.get("checkout");
      const sessionId = params.get("session_id");
      const refParam = params.get("ref");
      const storedRef = readStoredRef();
      const incomingRef = (refParam || storedRef || "").trim();
      if (incomingRef) {
        storeRef(incomingRef);
        try {
          await fetch("/api/growth/ref", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ref: incomingRef }),
          });
        } catch {
          /* referrer is best-effort */
        }
      }
      setEarlyBannerVisible(!bannerWasDismissed());

      if (checkout === "success" && sessionId) {
        try {
          const res = await fetch("/api/checkout/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ session_id: sessionId }),
          });
          const data = await res.json().catch(() => ({}));
          if (!cancelled) {
            if (data.trialAlreadyUsed) {
              showToast(
                data.message ||
                  "Trial already used on this card, subscribe for $5.99/mo"
              );
              if (res.ok && data.subscribed) setSubscribed(true);
            } else if (res.ok && data.subscribed) {
              setSubscribed(true);
              showToast("Welcome to TrooperPing Pro!");
            } else {
              showToast(data.message || "Checkout pending — try refreshing");
            }
          }
        } catch {
          if (!cancelled) showToast("Could not finalize checkout");
        }
        window.history.replaceState({}, "", "/");
      } else if (checkout === "cancel") {
        showToast("Checkout canceled");
        window.history.replaceState({}, "", "/");
      } else if (refParam) {
        window.history.replaceState({}, "", "/");
      }

      const isSub = await refreshMe();
      if (cancelled) return;
      const gpsPos = userPosRef.current;
      if (gpsPos) {
        await fetchPings(gpsPos.lat, gpsPos.lng, isSub);
      } else {
        setCenter(AUSTIN);
        await fetchPings(AUSTIN.lat, AUSTIN.lng, isSub);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (gps.phase === "denied" && armRecoveryOnDenyRef.current) {
      armRecoveryOnDenyRef.current = false;
      setGpsRecoveryOpen(true);
    }
  }, [gps.phase]);

  // Refresh nearby pings without prompting for location.
  useEffect(() => {
    if (!meLoaded) return;
    const pos = userPosRef.current;
    if (pos && !didFetchGpsPingsRef.current) {
      didFetchGpsPingsRef.current = true;
      void fetchPings(pos.lat, pos.lng, subscribed);
    }
    const id = window.setInterval(() => {
      const c = userPosRef.current || centerRef.current;
      void fetchPings(c.lat, c.lng, subscribedRef.current);
    }, 45_000);
    return () => window.clearInterval(id);
  }, [meLoaded, subscribed, fetchPings]);

  const requestLiveGps = useCallback(() => {
    if (gps.phase === "unsupported") {
      showToast("Geolocation not supported");
      return;
    }
    if (gps.phase === "denied") {
      setGpsRecoveryOpen(true);
      return;
    }
    armRecoveryOnDenyRef.current = true;
    gps.start();
    if (pinDropRef.current) return;
    if (navPhaseRef.current === "preview") return;
    if (
      navPhaseRef.current === "navigating" ||
      navPhaseRef.current === "arrived"
    ) {
      setFollowUser(true);
      setHeadingUp(true);
      setRecenterToken((n) => n + 1);
      return;
    }
    setFollowUser(true);
    setRecenterToken((n) => n + 1);
    const pos = userPosRef.current;
    if (pos) {
      setCenter(pos);
      setFlyTo({ lat: pos.lat, lng: pos.lng, zoom: 13 });
      centerOnNextFixRef.current = false;
    } else {
      centerOnNextFixRef.current = true;
    }
  }, [gps, showToast]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchBusy(false);
      setSearchError(false);
      return;
    }
    const origin = userPos || center;
    const controller = new AbortController();
    const handle = setTimeout(() => {
      setSearchBusy(true);
      setSearchError(false);
      const params = new URLSearchParams({
        q,
        lat: String(origin.lat),
        lng: String(origin.lng),
      });
      fetch(`/api/places/search?${params.toString()}`, {
        signal: controller.signal,
      })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error("search failed");
          setSearchResults((data.results || []) as PlaceResult[]);
          setSearchError(false);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          if (error instanceof Error && error.name === "AbortError") return;
          setSearchResults([]);
          setSearchError(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchBusy(false);
        });
    }, 380);
    return () => {
      clearTimeout(handle);
      controller.abort();
    };
  }, [searchQuery, searchRetry, userPos, center]);

  async function startCheckout() {
    setCheckoutBusy(true);
    setCheckoutError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCheckoutError(
          data.message ||
            data.error ||
            "Checkout unavailable. Configure Stripe keys."
        );
        setPaywallOpen(true);
        return;
      }
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      setCheckoutError("No checkout URL returned");
      setPaywallOpen(true);
    } catch {
      setCheckoutError("Network error starting checkout");
      setPaywallOpen(true);
    } finally {
      setCheckoutBusy(false);
    }
  }

  async function handleInviteFriends() {
    let code = inviteCode;
    if (!code) {
      try {
        const res = await fetch("/api/me");
        const data = await res.json().catch(() => ({}));
        if (typeof data.inviteCode === "string") {
          code = data.inviteCode;
          setInviteCode(code);
        }
      } catch {
        /* fall through */
      }
    }
    if (!code) {
      showToast("Could not create invite link");
      return;
    }
    const result = await shareInviteLink(inviteUrlForCode(code));
    if (result === "copied") showToast("Invite link copied");
    else if (result === "failed") showToast("Could not share invite link");
    setInvitePromptOpen(false);
  }

  async function openBillingPortal() {
    try {
      const res = await fetch("/api/billing-portal", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.message || "Billing portal unavailable");
        return;
      }
      if (data.url) window.location.href = data.url;
    } catch {
      showToast("Could not open billing portal");
    }
  }

  async function handleDropPin(data: {
    lat: number;
    lng: number;
    type: PingType;
    note?: string;
    anonymous: boolean;
    label: string;
  }) {
    const res = await fetch("/api/pings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lat: data.lat,
        lng: data.lng,
        type: data.type,
        note: data.note,
        anonymous: data.anonymous,
        ref: readStoredRef() || undefined,
      }),
    });
    if (res.status === 429) {
      const j = await res.json().catch(() => ({}));
      throw new Error(
        `Slow down — try again in ${j.retryAfterSec ?? 60}s`
      );
    }
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || "Report failed");
    }
    const posted = await res.json().catch(() => ({}));
    showToast(
      `${data.type === "speed_check" ? "Speed check dropped" : "Trooper pin dropped"} · ${data.label}`
    );
    const isSub = await refreshMe();
    if (posted?.growth?.inviteVerificationNeeded) {
      phoneVerifyDismissedRef.current = false;
      setPhoneVerifyOpen(true);
    }
    if (!isSub) {
      window.setTimeout(() => {
        showToast(
          trialDays > 0
            ? `Start a ${trialDays}-day Pro trial — card required, then $5.99/mo unless canceled`
            : "Unlock live locations with Pro ($5.99/mo)"
        );
      }, 3400);
    }
    setInvitePromptOpen(true);
    await fetchPings(data.lat, data.lng, isSub);
    if (heatmapEnabled) void heatmap.refresh();
  }

  async function handleFlag(id: string) {
    if (!subscribed) {
      setPaywallOpen(true);
      return;
    }
    try {
      const res = await fetch(`/api/pings/${id}/flag`, { method: "POST" });
      if (res.status === 402) {
        setPaywallOpen(true);
        return;
      }
      if (res.ok) {
        showToast("Flagged — thanks for keeping it honest");
        const c = userPos || center;
        fetchPings(c.lat, c.lng, true);
        setSelectedPing(null);
      } else {
        showToast("Could not flag");
      }
    } catch {
      showToast("Could not flag");
    }
  }

  async function handleAlertVote(id: string, vote: PingVote) {
    if (!subscribed) {
      setPaywallOpen(true);
      return;
    }
    if (voteBusy) return;
    setVoteBusy(true);
    try {
      const res = await fetch(`/api/pings/${id}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vote }),
      });
      if (res.status === 402) {
        setPaywallOpen(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error === "not_found" ? "That pin is already gone" : "Could not save vote");
        if (data.error === "not_found") {
          setPings((prev) => prev.filter((ping) => ping.id !== id));
        }
        return;
      }
      if (data.cleared) {
        setPings((prev) => prev.filter((ping) => ping.id !== id));
        setSelectedPing((prev) => (prev?.id === id ? null : prev));
        showToast("Marked gone — pin cleared");
        return;
      }
      setPings((prev) =>
        prev.map((ping) =>
          ping.id === id
            ? {
                ...ping,
                confirmations: Number(data.confirmations) || ping.confirmations,
                goneVotes: Number(data.goneVotes) || ping.goneVotes,
                freshAt:
                  typeof data.freshAt === "string" ? data.freshAt : ping.freshAt,
                alertReady:
                  vote === "still"
                    ? true
                    : ping.alertReady,
              }
            : ping
        )
      );
      if (vote === "still") {
        showToast(
          data.duplicate
            ? "You already confirmed this pin"
            : "Still there — thanks"
        );
      } else {
        showToast(
          data.duplicate ? "You already marked this gone" : "Gone vote recorded"
        );
      }
    } catch {
      showToast("Could not save vote");
    } finally {
      setVoteBusy(false);
    }
  }

  const armPinDrop = useCallback(() => {
    setFollowUser(false);
    setHeadingUp(false);
    setSearchOpen(false);
    setLayersOpen(false);
    setSelectedPing(null);
    setSelectedCamera(null);
    setSelectedPlace(null);
    setStreetSpot(null);
    setPinDrop(true);
  }, []);

  const openReport = useCallback(() => {
    armPinDrop();
    pinSeq.current += 1;
    if (userPos) {
      setPin({ lat: userPos.lat, lng: userPos.lng });
      setPinAnchor({
        kind: "point",
        lat: userPos.lat,
        lng: userPos.lng,
        seq: pinSeq.current,
        minZoom: 15.5,
      });
      return;
    }
    setPin(null);
    setPinAnchor({
      kind: "center",
      seq: pinSeq.current,
      minZoom: 15.5,
    });
  }, [armPinDrop, userPos]);

  const dropPinAt = useCallback(
    (lat: number, lng: number) => {
      armPinDrop();
      pinSeq.current += 1;
      setPin({ lat, lng });
      setPinAnchor({
        kind: "point",
        lat,
        lng,
        seq: pinSeq.current,
      });
    },
    [armPinDrop]
  );

  const onMapLongPress = useCallback(
    (lat: number, lng: number, meta?: { onRoad: boolean }) => {
      const tryStreetView =
        Boolean(meta?.onRoad) &&
        mapillaryEnabled &&
        navPhaseRef.current === "idle";
      if (!tryStreetView) {
        dropPinAt(lat, lng);
        return;
      }
      void fetchStreetView(lat, lng)
        .then((data) => {
          if (data.available && data.images.length > 0) {
            setSelectedPing(null);
            setSelectedCamera(null);
            setSelectedPlace(null);
            setSearchOpen(false);
            setLayersOpen(false);
            setStreetSpot({ lat, lng, images: data.images });
            return;
          }
          dropPinAt(lat, lng);
        })
        .catch(() => {
          dropPinAt(lat, lng);
        });
    },
    [dropPinAt, mapillaryEnabled]
  );

  const onPinChange = useCallback((lat: number, lng: number) => {
    if (!pinDropRef.current) return;
    setPin((prev) => {
      if (
        prev &&
        Math.abs(prev.lat - lat) < 1e-7 &&
        Math.abs(prev.lng - lng) < 1e-7
      ) {
        return prev;
      }
      return { lat, lng };
    });
  }, []);

  const cancelPinDrop = useCallback(() => {
    setPinDrop(false);
    setPin(null);
    setPinAnchor(null);
    if (
      navPhaseRef.current === "navigating" ||
      navPhaseRef.current === "arrived"
    ) {
      setFollowUser(true);
      setHeadingUp(true);
      setRecenterToken((n) => n + 1);
    }
  }, []);

  const snapPinToMe = useCallback(() => {
    if (gps.phase === "denied") {
      setGpsRecoveryOpen(true);
      return;
    }
    const jump = (lat: number, lng: number) => {
      pinSeq.current += 1;
      setPin({ lat, lng });
      setPinAnchor({
        kind: "point",
        lat,
        lng,
        seq: pinSeq.current,
        minZoom: 15.5,
      });
    };
    const pos = userPosRef.current;
    if (pos) {
      jump(pos.lat, pos.lng);
      return;
    }
    if (gps.phase === "unsupported") {
      showToast("Location unavailable — pan the map to the spot");
      return;
    }
    snapPinOnNextFixRef.current = true;
    armRecoveryOnDenyRef.current = true;
    gps.start();
    window.setTimeout(() => {
      if (!snapPinOnNextFixRef.current) return;
      snapPinOnNextFixRef.current = false;
      showToast("Location unavailable — pan the map to the spot");
    }, 12_000);
  }, [gps, showToast]);

  async function onCompassTap() {
    if (pinDropRef.current) {
      setHeadingUp(false);
      return;
    }
    if (
      permission === "needed" ||
      permission === "unknown" ||
      permission === "denied"
    ) {
      const ok = await requestPermission();
      if (!ok) {
        showToast("Compass permission needed for live heading");
      }
    }
    setHeadingUp((prev) => {
      const next = !prev;
      if (next) {
        setFollowUser(true);
        showToast("Heading-up follow on");
      } else {
        showToast("Map reset to north");
      }
      return next;
    });
  }

  function flyToPing(ping: Ping) {
    setSelectedPing(ping);
    setSelectedCamera(null);
    setSelectedEnforcement(null);
    setSelectedPlace(null);
    setStreetSpot(null);
    setFlyTo({ lat: ping.lat, lng: ping.lng, zoom: 14 });
    setFollowUser(false);
    setSearchOpen(false);
    setLayersOpen(false);
  }

  function flyToEnforcement(camera: EnforcementCamera) {
    setSelectedEnforcement(camera);
    setSelectedCamera(null);
    setSelectedPing(null);
    setSelectedPlace(null);
    setStreetSpot(null);
    setFlyTo({ lat: camera.lat, lng: camera.lng, zoom: 15 });
    setFollowUser(false);
    setSearchOpen(false);
    setLayersOpen(false);
  }

  function finishOnboarding(enableLocation: boolean) {
    writeOnboardingDone();
    setOnboardingOpen(false);
    if (enableLocation) {
      requestLiveGps();
      return;
    }
    gps.dismissPrompt();
  }

  function flyToCamera(camera: Camera) {
    setSelectedCamera(camera);
    setSelectedPing(null);
    setSelectedEnforcement(null);
    setSelectedPlace(null);
    setStreetSpot(null);
    setFlyTo({ lat: camera.lat, lng: camera.lng, zoom: 14 });
    setFollowUser(false);
    setSearchOpen(false);
    setLayersOpen(false);
  }

  function rememberPlace(place: PlaceResult) {
    setRecentDestinations(rememberRecentDestination(place));
  }

  function flyToPlace(place: PlaceResult) {
    rememberPlace(place);
    setSelectedPlace(place);
    setSelectedPing(null);
    setSelectedCamera(null);
    setSelectedEnforcement(null);
    setStreetSpot(null);
    setFlyTo({ lat: place.lat, lng: place.lng, zoom: 15 });
    setFollowUser(false);
    setSearchQuery("");
    setSearchResults([]);
    setSearchOpen(false);
  }

  function previewPlace(place: PlaceResult) {
    flyToPlace(place);
  }

  function goToPlace(place: PlaceResult) {
    rememberPlace(place);
    if (!userPosRef.current) {
      pendingPlaceGo.current = true;
      requestLiveGps();
      return;
    }
    pendingPlaceGo.current = false;
    setSelectedPlace(null);
    setSelectedPing(null);
    setSelectedCamera(null);
    setSearchOpen(false);
    setLayersOpen(false);
    void nav.startTo({ lat: place.lat, lng: place.lng, name: place.name });
  }

  const prevNavPhase = useRef<NavPhase>("idle");
  useEffect(() => {
    const prev = prevNavPhase.current;
    prevNavPhase.current = nav.phase;
    if (nav.phase === "navigating" && prev !== "navigating") {
      setFollowUser(true);
      setHeadingUp(true);
      setRecenterToken((n) => n + 1);
      setSearchOpen(false);
      setLayersOpen(false);
      setNavChromeOpen(false);
    }
    if (nav.phase === "preview") {
      setFollowUser(false);
    }
  }, [nav.phase]);

  const corridorIds = useMemo(() => {
    if (!subscribed || !nav.selectedRoute || nav.phase === "idle") return [];
    return pingsAlongRoute(
      pings,
      nav.selectedRoute.geometry.coordinates
    ).map((ping) => ping.id);
  }, [subscribed, pings, nav.selectedRoute, nav.phase]);

  const mapHeading =
    nav.phase === "navigating"
      ? travelHeading ?? nav.progress?.segmentBearing ?? heading
      : heading;

  const mapNavRoutes = useMemo(() => {
    if (nav.phase === "preview") return nav.routes;
    if (nav.selectedRoute) return [nav.selectedRoute];
    return [];
  }, [nav.phase, nav.routes, nav.selectedRoute]);

  const navPlace = useMemo<PlaceResult | null>(() => {
    if (!nav.destination) return null;
    return {
      id: "nav-destination",
      name: nav.destination.name,
      subtitle: "",
      category: "Destination",
      lat: nav.destination.lat,
      lng: nav.destination.lng,
      distanceKm: null,
    };
  }, [nav.destination]);

  const origin = userPos || center;
  const statsPos = useMemo(
    () => ({
      lat: Math.round(origin.lat * 100) / 100,
      lng: Math.round(origin.lng * 100) / 100,
    }),
    [origin.lat, origin.lng]
  );
  const socialStats = useSocialProof({ userPos, statsPos });
  const localWeather = useLocalWeather(userPos ?? center);
  const selectedDistance = useMemo(() => {
    const target =
      selectedPing || selectedCamera || selectedEnforcement || selectedPlace;
    if (!target || !origin) return null;
    return distanceKm(origin.lat, origin.lng, target.lat, target.lng);
  }, [selectedPing, selectedCamera, selectedEnforcement, selectedPlace, origin]);
  const placeStraightKm = useMemo(() => {
    if (!selectedPlace || !userPos) return null;
    return distanceKm(userPos.lat, userPos.lng, selectedPlace.lat, selectedPlace.lng);
  }, [selectedPlace, userPos]);

  useEffect(() => {
    if (!selectedPlace) {
      placeLookupId.current = null;
      setPlaceNameLoading(false);
      return;
    }
    const fromMap = selectedPlace.id.startsWith("poi-");
    const needsName = placeNeedsNameLookup(selectedPlace);
    const needsAddress = fromMap && !(selectedPlace.subtitle || "").trim();
    if (!needsName && !needsAddress) {
      setPlaceNameLoading(false);
      return;
    }
    if (placeLookupId.current === selectedPlace.id) return;
    placeLookupId.current = selectedPlace.id;
    const placeId = selectedPlace.id;
    const controller = new AbortController();
    if (needsName) setPlaceNameLoading(true);
    const params = new URLSearchParams({
      lat: String(selectedPlace.lat),
      lng: String(selectedPlace.lng),
      poi: "1",
    });
    void fetch(`/api/places/reverse?${params.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          name?: string | null;
          address?: string | null;
        };
        if (controller.signal.aborted) return;
        setSelectedPlace((current) => {
          if (!current || current.id !== placeId) return current;
          const nextName =
            needsName && typeof data.name === "string" && data.name.trim()
              ? data.name.trim()
              : current.name;
          const nextAddress =
            typeof data.address === "string" && data.address.trim()
              ? data.address.trim()
              : current.subtitle;
          return {
            ...current,
            name: nextName || current.category || "Place",
            subtitle: nextAddress || current.subtitle,
            nameFromTile: current.nameFromTile || Boolean(data.name),
          };
        });
      })
      .catch(() => {
        /* keep tile/category fallback */
      })
      .finally(() => {
        if (!controller.signal.aborted) setPlaceNameLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [selectedPlace]);

  useEffect(() => {
    if (!selectedPlace || !userPos) {
      setPlaceDrive(null);
      setPlaceDriveLoading(false);
      setPlaceDriveError(null);
      return;
    }
    let cancelled = false;
    setPlaceDriveLoading(true);
    setPlaceDriveError(null);
    void fetchNavRoutes(userPos, selectedPlace)
      .then((payload) => {
        if (cancelled) return;
        const route = payload.routes[0];
        setPlaceDrive(
          route
            ? {
                distanceMeters: route.distanceMeters,
                durationSeconds: route.durationSeconds,
              }
            : null
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPlaceDrive(null);
        setPlaceDriveError(
          err instanceof Error
            ? err.message
            : "Driving directions are temporarily unavailable."
        );
      })
      .finally(() => {
        if (!cancelled) setPlaceDriveLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPlace, userPos]);

  const startToRef = useRef(nav.startTo);
  startToRef.current = nav.startTo;

  useEffect(() => {
    if (!pendingPlaceGo.current || !userPos || !selectedPlace) return;
    const place = selectedPlace;
    pendingPlaceGo.current = false;
    setSelectedPlace(null);
    void startToRef.current({ lat: place.lat, lng: place.lng, name: place.name });
  }, [userPos, selectedPlace]);

  const themeClass = mapStyle === "day" ? "tp-theme-day" : "tp-theme-night";
  const needleRotation = heading == null ? 0 : heading;

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-[#0b0f17] text-zinc-100 ${themeClass} ${
        pinDrop ? "tp-pin-drop-active" : ""
      } ${navLive ? "tp-nav-active" : ""} ${
        nav.phase === "preview" ? "tp-nav-preview-open" : ""
      }`}
      style={
        {
          ["--tp-nav-chrome" as string]: navLive
            ? navChromeOpen
              ? "168px"
              : "118px"
            : "248px",
        } as CSSProperties
      }
    >
      {/* Map fills the true standalone viewport, including under the status bar. */}
      <div className="absolute inset-0">
        <MapView
          center={center}
          userPos={userPos}
          pings={pings}
          flyTo={flyTo}
          cameras={visibleCameras}
          showCameras={showCameras}
          enforcementCameras={enforcementCameras}
          showEnforcementCameras={showEnforcementCameras}
          onCameraViewport={onCameraViewport}
          onMapTap={() => {
            if (navLiveRef.current) setNavChromeOpen((open) => !open);
          }}
          mapStyle={mapStyle}
          heading={mapHeading}
          followUser={followUser}
          headingUp={headingUp}
          recenterToken={recenterToken}
          selectedPlace={navOpen ? navPlace : selectedPlace}
          onSelectPing={flyToPing}
          onSelectCamera={flyToCamera}
          onSelectEnforcement={flyToEnforcement}
          onSelectPlace={flyToPlace}
          pinDrop={pinDrop}
          pinAnchor={pinAnchor}
          onPinChange={onPinChange}
          onLongPress={onMapLongPress}
          navRoutes={mapNavRoutes}
          navActiveId={nav.selectedId}
          navFitToken={navOpen ? nav.fitToken : 0}
          navOverview={nav.overview}
          drivingCamera={nav.phase === "navigating" && !nav.overview}
          view3d={view3d}
          terrainEnabled={
            view3d && !(nav.phase === "navigating" && !nav.overview)
          }
          mapillaryToken={mapillaryToken}
          mapillaryCoverage={mapillaryEnabled && mapillaryCoverage}
          emphasisPingIds={corridorIds}
          heatmapEnabled={heatmapEnabled}
          heatmapCells={heatmap.cells}
          heatmapDetail={heatmap.detail}
          onSelectNavRoute={nav.phase === "preview" ? nav.selectRoute : undefined}
          onUserPan={() => {
            userPannedRef.current = true;
            setFollowUser(false);
          }}
        />
      </div>

      {!navLive && !pinDrop && (
        <div className="tp-safe-top-stack absolute top-0 left-0 right-0 z-20 pointer-events-none">
          <div
            data-tp-top-pills=""
            className="flex items-center justify-center gap-1.5 px-3"
          >
            <button
              type="button"
              onClick={() => {
                if (subscribed) setLayersOpen(true);
                else setPaywallOpen(true);
              }}
              className="tp-glass pointer-events-auto grid w-full max-w-[calc(100vw-1.5rem)] grid-cols-[1fr_auto_1fr] items-center gap-1 overflow-hidden rounded-full py-1 pl-1 pr-1.5 shadow-lg"
            >
              <span className="flex min-w-0 items-center gap-1.5 justify-self-start">
                <img
                  src="/brand/logo.png"
                  alt=""
                  width={22}
                  height={22}
                  className="h-[22px] w-[22px] shrink-0 rounded-full object-cover ring-1 ring-amber-500/40"
                />
                <span className="shrink-0 text-[12px] font-extrabold tracking-tight">
                  Trooper<span className="text-brand-teal">Ping</span>
                </span>
              </span>
              <span className="max-w-[38vw] truncate text-center text-[11px] font-semibold text-zinc-300">
                {status.startsWith("Could")
                  ? "Unavailable"
                  : nearbyHeaderStatus(nearbyCount)}
              </span>
              <span className="flex min-w-0 justify-end justify-self-end">
                {!subscribed && (
                  <span className="shrink-0 rounded-full bg-brand-magenta px-2 py-0.5 text-[10px] font-extrabold text-zinc-950">
                    Pro
                  </span>
                )}
              </span>
            </button>
          </div>
          {postedLimitMph != null && !navLive && (
            <div className="mt-1.5 flex justify-end px-3">
              <SpeedLimitSign mph={postedLimitMph} compact />
            </div>
          )}
          {toast && (
            <div className="mt-2 flex justify-center px-4 pointer-events-none">
              <div className="rounded-full bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 shadow-xl">
                {toast}
              </div>
            </div>
          )}
          {earlyBannerVisible &&
            meLoaded &&
            !subscribed &&
            earlyReporterRemaining > 0 && (
              <EarlyReporterBanner
                remaining={earlyReporterRemaining}
                onDismiss={() => {
                  dismissBanner();
                  setEarlyBannerVisible(false);
                }}
              />
            )}
        </div>
      )}

      {localWeather && !pinDrop && (
        <WeatherWidget
          weather={localWeather}
          compact={navLive}
          navLive={navLive}
        />
      )}

      {navLive && newsAvailable && !navChromeOpen && !pinDrop && (
        <div
          className="pointer-events-none absolute left-3 z-20"
          style={{
            bottom: "calc(var(--tp-nav-chrome) + var(--tp-safe-bottom) + 10px)",
            marginLeft: "var(--tp-safe-left)",
          }}
        >
          <LocalNewsButton onClick={() => setNewsOpen(true)} />
        </div>
      )}

      {navLive && toast && (
        <div
          className="pointer-events-none absolute inset-x-0 z-40 flex justify-center px-4"
          style={{ top: "calc(var(--tp-safe-top) + 8.5rem)" }}
        >
          <div className="rounded-full bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 shadow-xl">
            {toast}
          </div>
        </div>
      )}

      {gps.phase === "prompt" &&
        !gps.dismissed &&
        !gps.tracking &&
        !pinDrop &&
        !searchOpen &&
        !navLive &&
        !onboardingOpen && (
          <GpsPromptCard
            mode="enable"
            onEnable={requestLiveGps}
            onDismiss={gps.dismissPrompt}
          />
        )}
      {gpsRecoveryOpen && gps.phase === "denied" && (
        <GpsPromptCard
          mode="blocked"
          onDismiss={() => setGpsRecoveryOpen(false)}
        />
      )}

      {!navLive && (
        <div className="pointer-events-none absolute inset-x-0 z-40 flex justify-center" style={{ top: "calc(var(--tp-safe-top) + 52px)" }}>
          <OfflineBanner
            offline={offlineNav.offline}
            usingSavedRoute={shouldShowSavedRouteToast({
              online: !offlineNav.offline,
              fetchFailed: nav.routeFetchFailed,
              arrived: nav.phase === "arrived",
              usingSavedRoute: offlineNav.usingSavedRoute || nav.fromCache,
            })}
            offlineReady={false}
            updateReady={offlineNav.updateReady}
            onReloadUpdate={offlineNav.reloadUpdate}
          />
        </div>
      )}

      {navLive && !pinDrop && (
        <div className="tp-nav-top">
          <ManeuverBanner
            step={nav.progress?.step ?? null}
            thenStep={nav.progress?.thenStep ?? null}
            distanceMeters={nav.progress?.distanceToManeuverMeters ?? 0}
            destinationName={nav.destination?.name || "Destination"}
            arrived={nav.phase === "arrived"}
            rerouting={nav.rerouting}
            stepsOpen={nav.stepsOpen}
            steps={nav.selectedRoute?.steps ?? []}
            stepIndex={nav.progress?.stepIndex ?? 0}
            speedLimitMph={postedLimitMph}
            onToggleSteps={nav.toggleSteps}
          />
          <div className="pt-2">
            <OfflineBanner
              offline={offlineNav.offline}
              usingSavedRoute={shouldShowSavedRouteToast({
                online: !offlineNav.offline,
                fetchFailed: nav.routeFetchFailed,
                arrived: nav.phase === "arrived",
                usingSavedRoute: offlineNav.usingSavedRoute || nav.fromCache,
              })}
              offlineReady={offlineNav.offlineReady}
              updateReady={offlineNav.updateReady}
              onReloadUpdate={offlineNav.reloadUpdate}
            />
          </div>
          {subscribed && proximity.banner && (
            <div className="px-3 pt-2">
              <ProximityAlertCard
                inline
                banner={proximity.banner}
                busy={voteBusy}
                onVote={(id, vote) => void handleAlertVote(id, vote)}
                onDismiss={proximity.dismissBanner}
              />
            </div>
          )}
          {roadAlerts.alert && !proximity.banner && nav.phase === "navigating" && (
            <RoadAlertBanner
              inline
              alert={roadAlerts.alert}
              voiceEnabled={roadAlerts.voiceEnabled}
              onToggleVoice={roadAlerts.toggleVoice}
              onDismiss={roadAlerts.dismiss}
            />
          )}
        </div>
      )}

      {heatmapEnabled && heatmap.sparse && !pinDrop && !layersOpen && (
        <div className="pointer-events-none absolute left-1/2 top-[calc(var(--tp-safe-top)+4.7rem)] z-20 -translate-x-1/2 px-3">
          <p className="rounded-full bg-zinc-950/80 px-3 py-1.5 text-[11px] font-bold text-amber-100 shadow-lg">
            Not enough reports yet
          </p>
        </div>
      )}

      {subscribed && proximity.banner && !navLive && (
        <ProximityAlertCard
          banner={proximity.banner}
          busy={voteBusy}
          onVote={(id, vote) => void handleAlertVote(id, vote)}
          onDismiss={proximity.dismissBanner}
        />
      )}

      {(!navLive || navChromeOpen) && !searchOpen && (
        <>
          <div
            className={`pointer-events-none absolute right-3 z-20 flex -translate-y-1/2 flex-col items-end gap-2 pr-[var(--tp-safe-right)] ${
              pinDrop ? "top-[38%]" : "top-1/2"
            }`}
          >
            <button
              type="button"
              aria-label="Compass and heading"
              onClick={() => void onCompassTap()}
              className={`tp-glass tp-edge-btn pointer-events-auto flex flex-col items-center rounded-2xl px-2 py-1.5 shadow-lg ${
                headingUp ? "ring-2 ring-brand-teal/70" : ""
              }`}
            >
              <span className="relative flex h-8 w-8 items-center justify-center">
                <span
                  className="absolute inset-0 rounded-full"
                  style={{ transform: `rotate(${-needleRotation}deg)` }}
                >
                  <span className="absolute left-1/2 top-0.5 h-2 w-0.5 -translate-x-1/2 rounded-full bg-red-400" />
                  <span className="absolute bottom-0.5 left-1/2 h-2 w-0.5 -translate-x-1/2 rounded-full bg-white/70" />
                </span>
                <span className="text-[10px] font-black">N</span>
              </span>
              <span className="text-[10px] font-extrabold">Compass</span>
            </button>
            <button
              type="button"
              aria-label={view3d ? "Switch to 2D map" : "Switch to 3D map"}
              aria-pressed={view3d}
              onClick={toggleView3d}
              className={`tp-glass tp-edge-btn pointer-events-auto flex flex-col items-center rounded-2xl px-2 py-1.5 shadow-lg ${
                view3d ? "ring-2 ring-brand-teal/70 text-brand-teal" : ""
              }`}
            >
              <span className="text-[13px] font-black leading-none">
                {view3d ? "3D" : "2D"}
              </span>
              <span className="mt-0.5 text-[10px] font-extrabold">View</span>
            </button>
            <button
              type="button"
              aria-label="Recenter GPS"
              onClick={() => {
                if (pinDrop) {
                  snapPinToMe();
                  return;
                }
                requestLiveGps();
              }}
              disabled={gps.tracking && userPos == null}
              className={`tp-glass tp-edge-btn pointer-events-auto flex flex-col items-center rounded-2xl px-2 py-1.5 shadow-lg ${
                followUser ? "text-brand-teal" : ""
              }`}
            >
              <LocateFixed size={18} strokeWidth={2} aria-hidden />
              <span className="mt-0.5 text-[10px] font-extrabold">Recenter</span>
            </button>
          </div>

          {!pinDrop && (
            <div
              className="pointer-events-none absolute left-3 z-20 flex flex-col items-start gap-2"
              style={{
                bottom: navLive
                  ? "calc(var(--tp-nav-chrome) + var(--tp-safe-bottom) + 10px)"
                  : "calc(var(--tp-sheet-collapsed) + var(--tp-safe-bottom) + 10px)",
                marginLeft: "var(--tp-safe-left)",
              }}
            >
              {newsAvailable && (
                <LocalNewsButton onClick={() => setNewsOpen(true)} />
              )}
              <button
                type="button"
                aria-label="Map & Alerts"
                onClick={() => {
                  setSearchOpen(false);
                  setLayersOpen(true);
                }}
                className="tp-glass pointer-events-auto flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-2 text-[11px] font-extrabold shadow-lg"
              >
                <SlidersHorizontal size={16} strokeWidth={2} aria-hidden />
                Map & Alerts
                {showCameras && visibleCameras.length > 0 && (
                  <span className="rounded-full bg-brand-teal px-1.5 text-[10px] font-black text-zinc-950">
                    {visibleCameras.length > 99 ? "99+" : visibleCameras.length}
                  </span>
                )}
              </button>
            </div>
          )}
        </>
      )}

      <LocalNewsCard
        open={newsOpen && newsAvailable}
        news={localNews.news}
        loading={localNews.loading}
        onClose={() => setNewsOpen(false)}
      />

      {!pinDrop &&
        !navOpen &&
        !layersOpen &&
        !selectedPing &&
        !selectedCamera &&
        !selectedEnforcement &&
        !selectedPlace &&
        !streetSpot &&
        !onboardingOpen && (
        <MapSearchDock
          searchOpen={searchOpen}
          onSearchOpen={setSearchOpen}
          searchQuery={searchQuery}
          onSearchQuery={setSearchQuery}
          searchResults={searchResults}
          searchBusy={searchBusy}
          searchError={searchError}
          recentDestinations={recentDestinations}
          origin={origin}
          onRetrySearch={() => setSearchRetry((n) => n + 1)}
          onPickPlace={flyToPlace}
          onDirections={previewPlace}
          onClearRecents={() => {
            clearRecentDestinations();
            setRecentDestinations([]);
          }}
          onReport={openReport}
        />
      )}

      <LayersSheet
        open={layersOpen && !pinDrop}
        onClose={() => setLayersOpen(false)}
        mapStyle={mapStyle}
        onMapStyle={applyMapStyle}
        showCameras={showCameras}
        camerasLoading={camerasLoading}
        cameras={visibleCameras}
        cameraCount={visibleCameras.length}
        cameraStateFilter={cameraStateFilter}
        onCameraStateFilter={applyCameraStateFilter}
        onToggleCameras={() => void toggleCameras()}
        onNearbyCams={() => {
          const pos = userPos || center;
          if (isFarFromCameraStates(pos.lat, pos.lng)) {
            setCenter({
              lat: CAMERA_COVERAGE_OVERVIEW.lat,
              lng: CAMERA_COVERAGE_OVERVIEW.lng,
            });
            setFlyTo({ ...CAMERA_COVERAGE_OVERVIEW });
          } else {
            setCenter(pos);
            setFlyTo({ ...pos, zoom: 11 });
          }
          camerasFlewRef.current = true;
          lastCameraViewport.current = "";
          if (!showCameras) setShowCameras(true);
        }}
        onPickCamera={flyToCamera}
        cameraCredits={cameraCredits}
        showEnforcementCameras={showEnforcementCameras}
        enforcementCount={enforcementCameras.length}
        onToggleEnforcementCameras={() => {
          setShowEnforcementCameras((on) => {
            const next = !on;
            try {
              window.localStorage.setItem(
                "trooperping_enforcement_cameras",
                next ? "1" : "0"
              );
            } catch {
              /* private mode */
            }
            if (!next) setEnforcementCameras([]);
            else {
              lastEnforcementViewport.current = "";
              const pos = userPosRef.current || centerRef.current;
              void fetchEnforcementCameras({
                minLat: pos.lat - 0.35,
                maxLat: pos.lat + 0.35,
                minLng: pos.lng - 0.35,
                maxLng: pos.lng + 0.35,
                lat: pos.lat,
                lng: pos.lng,
              });
            }
            return next;
          });
        }}
        voiceEnabled={proximity.voiceEnabled}
        onToggleVoice={proximity.toggleVoice}
        subscribed={subscribed}
        stripeSubscribed={stripeSubscribed}
        grantExpiresAt={grantExpiresAt}
        nearbyCount={nearbyCount}
        pings={pings}
        origin={origin}
        onPickPing={flyToPing}
        onSubscribe={() => {
          setLayersOpen(false);
          setPaywallOpen(true);
        }}
        onManageBilling={() => void openBillingPortal()}
        heatmapEnabled={heatmapEnabled}
        heatmapLoading={heatmap.loading}
        heatmapFilter={heatmapFilter}
        heatmapSparse={heatmap.sparse}
        onToggleHeatmap={() => setHeatmapEnabled((on) => !on)}
        onHeatmapFilter={setHeatmapFilter}
        trustedReporter={trustedReporter}
        onInviteFriends={() => {
          setLayersOpen(false);
          void handleInviteFriends();
        }}
        view3d={view3d}
        onToggleView3d={toggleView3d}
        mapillaryAvailable={mapillaryEnabled}
        mapillaryCoverage={mapillaryCoverage}
        onToggleMapillaryCoverage={toggleMapillaryCoverage}
      />

      <InviteFriendsCard
        open={invitePromptOpen && !pinDrop && !navLive && !phoneVerifyOpen}
        inviteUrl={inviteCode ? inviteUrlForCode(inviteCode) : null}
        onInvite={() => void handleInviteFriends()}
        onClose={() => setInvitePromptOpen(false)}
      />

      <PhoneVerifyCard
        open={phoneVerifyOpen && !pinDrop && !navLive}
        onClose={() => {
          phoneVerifyDismissedRef.current = true;
          setPhoneVerifyOpen(false);
        }}
        onVerified={() => {
          phoneVerifyDismissedRef.current = true;
          setPhoneVerifyOpen(false);
          showToast("Phone verified");
          void refreshMe();
        }}
      />

      {!pinDrop &&
        !navOpen &&
        (selectedPing || selectedCamera || selectedEnforcement) && (
        <FeatureCard
          ping={selectedPing}
          camera={selectedCamera}
          enforcement={selectedEnforcement}
          distanceKm={selectedDistance}
          onClose={() => {
            setSelectedPing(null);
            setSelectedCamera(null);
            setSelectedEnforcement(null);
            setSelectedPlace(null);
            setStreetSpot(null);
          }}
          onFlag={handleFlag}
        />
      )}

      {!subscribed &&
        meLoaded &&
        !navLive &&
        !pinDrop &&
        !onboardingOpen && (
          <DelayedPingsBanner onGoPro={() => setPaywallOpen(true)} />
        )}

      {onboardingOpen &&
        shouldShowOnboarding({
          completed: false,
          navigating: navLive,
        }) && (
          <OnboardingFlow
            trialDays={trialDays}
            trialAlreadyUsed={trialAlreadyUsed}
            onSkip={() => finishOnboarding(false)}
            onEnableLocation={() => finishOnboarding(true)}
            onMaybeLater={() => finishOnboarding(false)}
          />
        )}

      {!pinDrop && !navOpen && streetSpot && !selectedPlace && (
        <StreetViewCard
          lat={streetSpot.lat}
          lng={streetSpot.lng}
          images={streetSpot.images}
          onClose={() => setStreetSpot(null)}
        />
      )}

      {!pinDrop && !navOpen && selectedPlace && (
        <PlaceCard
          place={selectedPlace}
          straightLineKm={placeStraightKm}
          drive={placeDrive}
          driveLoading={placeDriveLoading}
          driveError={placeDriveError}
          gpsReady={Boolean(userPos)}
          nameLoading={placeNameLoading}
          onGo={() => goToPlace(selectedPlace)}
          onClose={() => {
            pendingPlaceGo.current = false;
            placeLookupId.current = null;
            setSelectedPlace(null);
            setStreetSpot(null);
          }}
        />
      )}

      {!pinDrop && nav.phase === "preview" && (
        <RoutePreviewCard
          destinationName={nav.destination?.name || "Destination"}
          routes={nav.routes}
          selectedId={nav.selectedId}
          loading={nav.loading}
          error={nav.error}
          originApproximate={nav.originApproximate || !userPos}
          routeAlertCount={subscribed ? corridorIds.length : 0}
          trafficAware={nav.trafficAware}
          onSelect={nav.selectRoute}
          onStart={() => {
            if (!userPos) requestLiveGps();
            nav.start();
          }}
          offlineReady={offlineNav.offlineReady}
          onClose={() => {
            void finishNavTrip();
          }}
          onEnableGps={requestLiveGps}
        />
      )}

      {!pinDrop && navLive && nav.progress && (
        <NavTripBar
          etaMs={nav.progress.etaMs}
          remainingSeconds={nav.progress.remainingSeconds}
          remainingMeters={nav.progress.remainingMeters}
          trafficBadge={formatTrafficBadge(nav.selectedRoute)}
          voiceOn={nav.voiceOn}
          showRecenter={!followUser || nav.overview}
          arrived={nav.phase === "arrived"}
          routeAlertCount={subscribed ? corridorIds.length : 0}
          speedMph={speedMph}
          speedAccuracyM={speedAccuracyM}
          speedLimitMph={postedLimitMph}
          overLimit={overLimit}
          chromeOpen={navChromeOpen}
          onToggleChrome={() => setNavChromeOpen((open) => !open)}
          onToggleVoice={nav.toggleVoice}
          onOverview={() => {
            if (!followUser || nav.overview) {
              nav.setOverview(false);
              setFollowUser(true);
              setHeadingUp(true);
              setRecenterToken((n) => n + 1);
              return;
            }
            nav.setOverview(true);
            setFollowUser(false);
          }}
          onOpenLayers={() => {
            setNavChromeOpen(true);
            setLayersOpen(true);
          }}
          onReport={openReport}
          onEnd={() => {
            void finishNavTrip();
          }}
          onDone={() => {
            void finishNavTrip(true);
          }}
        />
      )}

      {pinDrop && (
        <PinDropCard
          pin={pin}
          userPos={userPos}
          onMyLocation={snapPinToMe}
          onCancel={cancelPinDrop}
          onSubmit={handleDropPin}
          trustedReporter={trustedReporter}
        />
      )}

      <PaywallModal
        open={paywallOpen}
        onClose={() => {
          setPaywallOpen(false);
          setCheckoutError(null);
        }}
        onSubscribe={startCheckout}
        busy={checkoutBusy}
        error={checkoutError}
        socialProofLine={paywallSocialProofLine(socialStats)}
        trialDays={trialDays}
        trialAlreadyUsed={trialAlreadyUsed}
      />
    </div>
  );
}
