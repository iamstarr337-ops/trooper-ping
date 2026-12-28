"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Ping, DEFAULT_RADIUS_KM } from "@/lib/types";
import { estimateMph, type SpeedSample } from "@/lib/gpsSpeed";
import ReportSheet from "./ReportSheet";
import PaywallModal from "./PaywallModal";
import Speedometer from "./Speedometer";
import AddToHomeScreen from "./AddToHomeScreen";
import type { Camera } from "@/lib/cameras/types";
import {
  CAMERA_COVERAGE_OVERVIEW,
  isFarFromCameraStates,
} from "@/lib/cameras/types";
import type { CameraViewport } from "./MapView";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full flex items-center justify-center bg-zinc-950 text-zinc-400">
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
  const [demo, setDemo] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [meLoaded, setMeLoaded] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [speedMph, setSpeedMph] = useState<number | null>(null);
  const [speedAccuracyM, setSpeedAccuracyM] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("Finding nearby pings…");
  const [showCameras, setShowCameras] = useState(false);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [camerasLoading, setCamerasLoading] = useState(false);
  const [cameraCredits, setCameraCredits] = useState<string[]>([]);
  const camerasFlewRef = useRef(false);
  const cameraFetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCameraViewport = useRef<string>("");
  const showCamerasRef = useRef(false);
  showCamerasRef.current = showCameras;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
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

  const onCameraViewport = useCallback(
    (viewport: CameraViewport) => {
      if (!showCamerasRef.current) return;
      const key = [
        viewport.minLat.toFixed(2),
        viewport.maxLat.toFixed(2),
        viewport.minLng.toFixed(2),
        viewport.maxLng.toFixed(2),
      ].join(",");
      if (key === lastCameraViewport.current) return;
      if (cameraFetchTimer.current) clearTimeout(cameraFetchTimer.current);
      cameraFetchTimer.current = setTimeout(() => {
        lastCameraViewport.current = key;
        void fetchCameras(viewport);
      }, 280);
    },
    [fetchCameras]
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

  const refreshMe = useCallback(async () => {
    try {
      const res = await fetch("/api/me");
      if (!res.ok) throw new Error("me failed");
      const data = await res.json();
      setSubscribed(Boolean(data.subscribed));
      setMeLoaded(true);
      return Boolean(data.subscribed);
    } catch {
      setSubscribed(false);
      setMeLoaded(true);
      return false;
    }
  }, []);

  const fetchPings = useCallback(
    async (lat: number, lng: number, isSub?: boolean) => {
      const sub = isSub ?? subscribed;
      try {
        const res = await fetch(
          `/api/pings?lat=${lat}&lng=${lng}&radiusKm=${DEFAULT_RADIUS_KM}${
            sub ? "" : "&demo=1"
          }`
        );
        if (!res.ok) throw new Error("fetch failed");
        const data = await res.json();
        setPings(data.pings || []);
        const isDemo = Boolean(data.demo) || !sub;
        setDemo(isDemo);
        if (isDemo) {
          setStatus(
            `Demo · ${data.count ?? 0} Austin sample ping${
              (data.count ?? 0) === 1 ? "" : "s"
            }`
          );
        } else {
          setStatus(
            `${data.count ?? 0} ping${(data.count ?? 0) === 1 ? "" : "s"} nearby`
          );
        }
      } catch {
        setStatus("Could not load pings");
      }
    },
    [subscribed]
  );

  const locate = useCallback(() => {
    if (!navigator.geolocation) {
      showToast("Geolocation not supported");
      fetchPings(AUSTIN.lat, AUSTIN.lng);
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserPos(p);
        if (subscribed) {
          setCenter(p);
          setFlyTo({ ...p, zoom: 13 });
          fetchPings(p.lat, p.lng, true);
        } else {
          // Free users stay on Austin demo map
          setCenter(AUSTIN);
          setFlyTo({ ...AUSTIN, zoom: 12 });
          fetchPings(AUSTIN.lat, AUSTIN.lng, false);
        }
        setLocating(false);
      },
      () => {
        setLocating(false);
        showToast(
          subscribed
            ? "Location denied — showing Austin"
            : "Showing Austin demo — subscribe for live nearby"
        );
        setCenter(AUSTIN);
        setFlyTo({ ...AUSTIN, zoom: 12 });
        fetchPings(AUSTIN.lat, AUSTIN.lng);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30_000 }
    );
  }, [fetchPings, showToast, subscribed]);

  // Complete Checkout return + load me
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const checkout = params.get("checkout");
      const sessionId = params.get("session_id");

      if (checkout === "success" && sessionId) {
        try {
          const res = await fetch("/api/checkout/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ session_id: sessionId }),
          });
          const data = await res.json().catch(() => ({}));
          if (!cancelled) {
            if (res.ok && data.subscribed) {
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
      }

      const isSub = await refreshMe();
      if (cancelled) return;
      if (isSub) {
        // locate will run below via effect dependency — kick off Austin first then locate
        setCenter(AUSTIN);
        await fetchPings(AUSTIN.lat, AUSTIN.lng, true);
      } else {
        setCenter(AUSTIN);
        setFlyTo({ ...AUSTIN, zoom: 12 });
        await fetchPings(AUSTIN.lat, AUSTIN.lng, false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Locate after we know subscription status
  useEffect(() => {
    if (!meLoaded) return;
    locate();
    const id = setInterval(() => {
      if (subscribed) {
        const c = userPos || center;
        fetchPings(c.lat, c.lng, true);
      } else {
        fetchPings(AUSTIN.lat, AUSTIN.lng, false);
      }
    }, 45_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meLoaded, subscribed]);


  // Continuous GPS for speedometer (+ refresh user position)
  const lastSpeedSample = useRef<SpeedSample | null>(null);
  const smoothedMphRef = useRef<number | null>(null);

  useEffect(() => {
    if (!meLoaded) return;
    let cancelled = false;
    let watchId: string | number | null = null;
    let usedCapacitor = false;

    const onReading = (coords: {
      latitude: number;
      longitude: number;
      speed: number | null;
      accuracy: number | null;
      timestamp?: number;
    }) => {
      if (cancelled) return;
      const now = coords.timestamp || Date.now();
      setUserPos({ lat: coords.latitude, lng: coords.longitude });

      const { mph, sample, source } = estimateMph({
        lat: coords.latitude,
        lng: coords.longitude,
        t: now,
        speedMs: coords.speed,
        accuracy: coords.accuracy,
        prev: lastSpeedSample.current,
        smoothedMph: smoothedMphRef.current,
      });

      if (source !== "hold") {
        lastSpeedSample.current = sample;
      }
      smoothedMphRef.current = mph;
      setSpeedMph(mph);
      setSpeedAccuracyM(sample.accuracy);
    };

    (async () => {
      try {
        const { Capacitor } = await import("@capacitor/core");
        if (Capacitor.isNativePlatform()) {
          const { Geolocation } = await import("@capacitor/geolocation");
          usedCapacitor = true;
          watchId = await Geolocation.watchPosition(
            {
              enableHighAccuracy: true,
              timeout: 20_000,
              maximumAge: 0,
            },
            (pos, err) => {
              if (err || !pos) return;
              onReading({
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
                speed:
                  pos.coords.speed == null || Number.isNaN(pos.coords.speed)
                    ? null
                    : pos.coords.speed,
                accuracy: pos.coords.accuracy ?? null,
                timestamp: pos.timestamp,
              });
            }
          );
          return;
        }
      } catch {
        /* fall through to browser geolocation */
      }

      if (!navigator.geolocation) return;
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          onReading({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            speed:
              pos.coords.speed == null || Number.isNaN(pos.coords.speed)
                ? null
                : pos.coords.speed,
            accuracy: pos.coords.accuracy ?? null,
            timestamp: pos.timestamp,
          });
        },
        () => {
          /* denied / timeout */
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 }
      );
    })();

    return () => {
      cancelled = true;
      (async () => {
        if (watchId == null) return;
        if (usedCapacitor && typeof watchId === "string") {
          try {
            const { Geolocation } = await import("@capacitor/geolocation");
            await Geolocation.clearWatch({ id: watchId });
          } catch {
            /* ignore */
          }
        } else if (typeof watchId === "number") {
          navigator.geolocation.clearWatch(watchId);
        }
      })();
    };
  }, [meLoaded]);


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
        return;
      }
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      setCheckoutError("No checkout URL returned");
    } catch {
      setCheckoutError("Network error starting checkout");
    } finally {
      setCheckoutBusy(false);
    }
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

  async function handleReport(data: {
    type: "moving" | "parked";
    note?: string;
    anonymous: boolean;
  }) {
    if (!subscribed) {
      setPaywallOpen(true);
      throw new Error("Subscribe to report live pings");
    }
    const pos = userPos || center;
    const res = await fetch("/api/pings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lat: pos.lat,
        lng: pos.lng,
        type: data.type,
        note: data.note,
        anonymous: data.anonymous,
      }),
    });
    if (res.status === 402) {
      setPaywallOpen(true);
      throw new Error("Subscribe to unlock reporting");
    }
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
    showToast("Ping sent — thanks!");
    await fetchPings(pos.lat, pos.lng, true);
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
      } else {
        showToast("Could not flag");
      }
    } catch {
      showToast("Could not flag");
    }
  }

  function openReport() {
    if (!subscribed) {
      setPaywallOpen(true);
      return;
    }
    if (!userPos) {
      showToast("Enable location to report accurately");
      locate();
      return;
    }
    setReportOpen(true);
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b0f17] text-zinc-100">
      {/* Map fills the true standalone viewport, including under the status bar. */}
      <div className="absolute inset-0">
        <MapView
          center={center}
          userPos={subscribed ? userPos : null}
          pings={pings}
          onFlag={handleFlag}
          flyTo={flyTo}
          demo={demo || !subscribed}
          cameras={cameras}
          showCameras={showCameras}
          onCameraViewport={onCameraViewport}
        />
      </div>

      {/* Top stack: header, demo banner, and toasts sit below the status bar / Dynamic Island. */}
      <div className="tp-safe-top-stack absolute top-0 inset-x-0 z-20 flex flex-col gap-2 pointer-events-none">
        <header className="pointer-events-none">
          <div className="pointer-events-auto mx-3 flex items-center justify-between rounded-2xl bg-zinc-900/90 border border-zinc-700/80 backdrop-blur-md px-4 py-3 shadow-lg">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/brand/logo.png"
                alt=""
                width={40}
                height={40}
                className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-amber-500/40"
              />
              <div className="min-w-0">
                <h1 className="text-base font-extrabold tracking-tight leading-none">
                  Trooper<span className="text-sky-400">Ping</span>
                  {subscribed && (
                    <span className="ml-1.5 text-[10px] font-bold uppercase tracking-wide text-amber-300 align-middle">
                      Pro
                    </span>
                  )}
                </h1>
                <p className="text-[10px] text-zinc-500 mt-0.5 truncate">
                  {status}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {subscribed ? (
                <button
                  type="button"
                  onClick={openBillingPortal}
                  className="text-[11px] text-zinc-300 hover:text-sky-300 border border-zinc-600 rounded-lg px-2 py-1"
                >
                  Manage billing
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setPaywallOpen(true)}
                  className="text-[11px] font-bold text-zinc-950 bg-sky-400 hover:bg-sky-300 rounded-lg px-2.5 py-1"
                >
                  Subscribe
                </button>
              )}
              <Link
                href="/privacy"
                className="text-[11px] text-zinc-400 hover:text-sky-300 underline-offset-2 hover:underline"
              >
                Privacy
              </Link>
              <Link
                href="/terms"
                className="text-[11px] text-zinc-400 hover:text-sky-300 underline-offset-2 hover:underline"
              >
                Terms
              </Link>
            </div>
          </div>
        </header>

        {!subscribed && meLoaded && (
          <div className="px-3 pointer-events-none">
            <button
              type="button"
              onClick={() => setPaywallOpen(true)}
              className="pointer-events-auto w-full max-w-md mx-auto flex items-center justify-between gap-2 rounded-xl bg-gradient-to-r from-sky-600/95 to-indigo-600/95 border border-sky-400/40 px-3.5 py-2.5 shadow-lg text-left"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-white">
                  Demo map · Austin only
                </p>
                <p className="text-[10px] text-sky-100/90 truncate">
                  Subscribe for live nationwide feed &amp; reporting
                </p>
              </div>
              <span className="shrink-0 text-xs font-extrabold bg-white text-sky-700 rounded-lg px-2.5 py-1.5">
                $5.99/mo
              </span>
            </button>
          </div>
        )}

        {toast && (
          <div className="flex justify-center px-4 pointer-events-none">
            <div className="rounded-full bg-zinc-100 text-zinc-900 text-sm font-medium px-4 py-2 shadow-xl">
              {toast}
            </div>
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div className="tp-safe-bottom-stack absolute bottom-0 inset-x-0 z-20 pointer-events-none">
        <div className="pointer-events-auto flex flex-col items-center gap-3 max-w-md mx-auto">
          <AddToHomeScreen />
          <div className="flex w-full items-center gap-2">
            <button
              type="button"
              onClick={toggleCameras}
              disabled={camerasLoading}
              aria-pressed={showCameras}
              className={`flex-1 rounded-xl border py-2.5 text-xs font-semibold shadow-lg disabled:opacity-60 ${
                showCameras
                  ? "bg-slate-600/95 border-sky-400/50 text-sky-100"
                  : "bg-zinc-900/95 border-zinc-600 text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              {camerasLoading
                ? "Loading cameras…"
                : showCameras
                  ? "Cameras on"
                  : "Cameras"}
            </button>
            {showCameras && (
              <button
                type="button"
                onClick={() => {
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
                }}
                className="shrink-0 rounded-xl bg-zinc-900/95 border border-zinc-600 px-3 py-2.5 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800 shadow-lg"
              >
                Nearby cams
              </button>
            )}
          </div>
          {showCameras && cameraCredits.length > 0 && (
            <p className="text-[9px] text-zinc-400 text-center px-2 py-1 leading-snug rounded-lg bg-zinc-950/80">
              Feeds: {cameraCredits.join(" · ")} · as-is, not affiliated
            </p>
          )}
          <div className="flex w-full items-end gap-3">
            <Speedometer mph={speedMph} active={speedMph != null} accuracyM={speedAccuracyM} />
            <button
              type="button"
              onClick={locate}
              disabled={locating}
              className="flex-1 rounded-2xl bg-zinc-900/95 border border-zinc-600 py-3.5 text-sm font-semibold shadow-lg hover:bg-zinc-800 disabled:opacity-60"
            >
              {locating ? "Locating…" : "📍 Locate me"}
            </button>
          </div>
          <button
            type="button"
            onClick={openReport}
            className="w-full rounded-2xl bg-gradient-to-b from-sky-400 to-sky-600 text-zinc-950 font-extrabold text-lg py-4 shadow-[0_8px_32px_rgba(14,165,233,0.45)] active:scale-[0.98] transition border border-sky-300/40"
          >
            {subscribed ? "I see a trooper" : "Subscribe to report — $5.99/mo"}
          </button>
          <p className="text-[10px] text-zinc-500 text-center px-2">
            Crowdsourced · fades after ~45m · obey the law · no unsafe driving
          </p>
        </div>
      </div>

      <ReportSheet
        open={reportOpen}
        lat={(userPos || center).lat}
        lng={(userPos || center).lng}
        onClose={() => setReportOpen(false)}
        onSubmit={handleReport}
      />

      <PaywallModal
        open={paywallOpen}
        onClose={() => {
          setPaywallOpen(false);
          setCheckoutError(null);
        }}
        onSubscribe={startCheckout}
        busy={checkoutBusy}
        error={checkoutError}
      />
    </div>
  );
}
