"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  CircleMarker,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import { Ping, pingOpacity } from "@/lib/types";
import type { Camera } from "@/lib/cameras/types";
import { distanceKm } from "@/lib/geo";
import "leaflet/dist/leaflet.css";

const CAMERA_BOUNDS_PAD = 0.1;
const CAMERA_REFRESH_DEBOUNCE_MS = 175;
const MAX_VISIBLE_CAMERAS = 280;

function Recenter({
  lat,
  lng,
  zoom,
}: {
  lat: number;
  lng: number;
  zoom?: number;
}) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], zoom ?? map.getZoom(), { animate: true });
  }, [lat, lng, zoom, map]);
  return null;
}

function userIcon() {
  return L.divIcon({
    className: "",
    html: `<div style="
      width:18px;height:18px;border-radius:50%;
      background:#38bdf8;border:3px solid #fff;
      box-shadow:0 0 0 6px rgba(56,189,248,0.35);
    "></div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

function trooperIcon(type: string, opacity: number) {
  const color = type === "moving" ? "#f97316" : "#ef4444";
  return L.divIcon({
    className: "",
    html: `<div style="
      opacity:${opacity};
      width:28px;height:28px;border-radius:50%;
      background:${color};border:2px solid #fff;
      display:flex;align-items:center;justify-content:center;
      box-shadow:0 2px 8px rgba(0,0,0,0.5);
      font-size:14px;line-height:1;
    ">🚓</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

function cameraIcon() {
  return L.divIcon({
    className: "",
    html: `<div style="
      width:22px;height:22px;border-radius:6px;
      background:#334155;border:2px solid #94a3b8;
      display:flex;align-items:center;justify-content:center;
      box-shadow:0 1px 6px rgba(0,0,0,0.45);
    " title="Camera">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2" y="7" width="14" height="10" rx="2" fill="#94a3b8"/>
        <path d="M16 10l5-2v8l-5-2V10z" fill="#64748b"/>
        <circle cx="9" cy="12" r="2.5" fill="#1e293b"/>
      </svg>
    </div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -12],
  });
}

function ageLabel(createdAt: string): string {
  const mins = Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
}

function tnSmartWayUrl(camera: Camera): string {
  const numericId = camera.id.replace(/^tn-/i, "");
  return (
    camera.sourceUrl ||
    `https://smartway.tn.gov/allcams/camera/${numericId}`
  );
}

/** Keep only cameras in (padded) viewport; hard-cap by distance to center. */
function selectVisibleCameras(cameras: Camera[], map: L.Map): Camera[] {
  const bounds = map.getBounds().pad(CAMERA_BOUNDS_PAD);
  const center = map.getCenter();
  const inBounds: Camera[] = [];
  for (const cam of cameras) {
    if (bounds.contains([cam.lat, cam.lng])) inBounds.push(cam);
  }
  if (inBounds.length <= MAX_VISIBLE_CAMERAS) return inBounds;

  return inBounds
    .map((cam) => ({
      cam,
      d: distanceKm(cam.lat, cam.lng, center.lat, center.lng),
    }))
    .sort((a, b) => a.d - b.d)
    .slice(0, MAX_VISIBLE_CAMERAS)
    .map((x) => x.cam);
}

export interface CameraViewport {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  lat: number;
  lng: number;
}

function cameraViewportFromMap(map: L.Map): CameraViewport {
  const b = map.getBounds().pad(CAMERA_BOUNDS_PAD);
  const c = map.getCenter();
  return {
    minLat: b.getSouth(),
    maxLat: b.getNorth(),
    minLng: b.getWest(),
    maxLng: b.getEast(),
    lat: c.lat,
    lng: c.lng,
  };
}

function VisibleCameraLayer({
  cameras,
  icon,
  onViewportChange,
}: {
  cameras: Camera[];
  icon: L.DivIcon;
  onViewportChange?: (viewport: CameraViewport) => void;
}) {
  const map = useMap();
  const [visible, setVisible] = useState<Camera[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(() => {
    setVisible(selectVisibleCameras(cameras, map));
    onViewportChange?.(cameraViewportFromMap(map));
  }, [cameras, map, onViewportChange]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useMapEvents({
    moveend() {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(refresh, CAMERA_REFRESH_DEBOUNCE_MS);
    },
    zoomend() {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(refresh, CAMERA_REFRESH_DEBOUNCE_MS);
    },
  });

  return (
    <>
      {visible.map((cam) => (
        <Marker
          key={cam.id}
          position={[cam.lat, cam.lng]}
          icon={icon}
          zIndexOffset={-100}
        >
          <Popup maxWidth={260} minWidth={180}>
            <CameraPopupBody camera={cam} />
          </Popup>
        </Marker>
      ))}
    </>
  );
}

function CameraPopupBody({ camera }: { camera: Camera }) {
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(
    camera.snapshotUrl ?? null
  );
  const [videoUrl, setVideoUrl] = useState<string | null>(
    camera.videoUrl ?? null
  );
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setSnapshotUrl(camera.snapshotUrl ?? null);
    setVideoUrl(camera.videoUrl ?? null);
    setErr(null);

    if (camera.state !== "MS") return;
    if (camera.snapshotUrl) return;

    const siteId = camera.id.replace(/^ms-/i, "");
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/cameras/ms/${siteId}`);
        if (!res.ok) throw new Error("load failed");
        const data = await res.json();
        if (cancelled) return;
        setSnapshotUrl(data.snapshotUrl || null);
        setVideoUrl(data.videoUrl || null);
      } catch {
        if (!cancelled) setErr("Snapshot unavailable");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [camera.id, camera.state, camera.snapshotUrl, camera.videoUrl]);

  const smartWayUrl = camera.state === "TN" ? tnSmartWayUrl(camera) : null;
  // TN primary link is SmartWay; skip redundant Source row.
  const showSource = camera.state !== "TN" && !!camera.sourceUrl;
  const isHls =
    !!videoUrl &&
    (videoUrl.includes(".m3u8") || videoUrl.includes("/playlist.m3u8"));
  const videoLinkLabel = isHls
    ? "Open live stream (HLS)"
    : "Open video / stream";
  const sourceLabel =
    camera.state === "MS" ? "View on MDOT" : "Source";
  const [hlsNative, setHlsNative] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !isHls) {
      setHlsNative(false);
      return;
    }
    const supported = Boolean(
      el.canPlayType("application/vnd.apple.mpegurl") ||
        el.canPlayType("application/x-mpegURL")
    );
    setHlsNative(supported);
  }, [isHls, videoUrl]);

  return (
    <div className="text-sm min-w-[180px] max-w-[240px]">
      <div className="font-semibold text-gray-900 leading-snug">
        {camera.name}
      </div>
      <div className="text-gray-600 text-[11px] mt-0.5">{camera.credit}</div>
      {loading && (
        <p className="mt-2 text-[11px] text-gray-500">Loading snapshot…</p>
      )}
      {err && !loading && (
        <p className="mt-2 text-[11px] text-amber-700">{err}</p>
      )}
      {snapshotUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={snapshotUrl}
          alt=""
          className="mt-2 w-full rounded border border-gray-200 bg-gray-100"
          style={{ maxHeight: 140, objectFit: "cover" }}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = "none";
          }}
        />
      )}
      {isHls && videoUrl && (
        <video
          ref={videoRef}
          src={hlsNative ? videoUrl : undefined}
          className={`mt-2 w-full rounded border border-gray-200 bg-black ${
            hlsNative ? "" : "hidden"
          }`}
          style={{ maxHeight: 150 }}
          playsInline
          controls
          autoPlay
          muted
          onError={() => setHlsNative(false)}
        />
      )}
      {smartWayUrl ? (
        <>
          <a
            href={smartWayUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-block text-xs text-sky-700 underline"
          >
            Open on SmartWay
          </a>
          {videoUrl && (
            <a
              href={videoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 block text-[10px] text-gray-500 underline"
            >
              HLS stream
            </a>
          )}
        </>
      ) : (
        videoUrl &&
        (!isHls || !hlsNative) && (
          <a
            href={videoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-block text-xs text-sky-700 underline"
          >
            {videoLinkLabel}
          </a>
        )
      )}
      {showSource && camera.sourceUrl && (
        <a
          href={camera.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 block text-[10px] text-gray-500 underline"
        >
          {sourceLabel}
        </a>
      )}
      <p className="mt-2 text-[10px] text-gray-500 leading-snug">
        {camera.credit} · as-is DOT feed; not affiliated
      </p>
    </div>
  );
}

interface MapViewProps {
  center: { lat: number; lng: number };
  userPos: { lat: number; lng: number } | null;
  pings: Ping[];
  onFlag: (id: string) => void;
  flyTo?: { lat: number; lng: number; zoom?: number } | null;
  /** Free / demo mode — limited markers, no flag */
  demo?: boolean;
  cameras?: Camera[];
  showCameras?: boolean;
  onCameraViewport?: (viewport: CameraViewport) => void;
}

export default function MapView({
  center,
  userPos,
  pings,
  onFlag,
  flyTo,
  demo = false,
  cameras = [],
  showCameras = false,
  onCameraViewport,
}: MapViewProps) {
  const uIcon = useMemo(() => userIcon(), []);
  const cIcon = useMemo(() => cameraIcon(), []);

  return (
    <div className="relative h-full w-full">
      <MapContainer
        center={[center.lat, center.lng]}
        zoom={12}
        className={`h-full w-full z-0 ${demo ? "tp-demo-map" : ""}`}
        zoomControl={false}
        attributionControl={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
        {flyTo && (
          <Recenter lat={flyTo.lat} lng={flyTo.lng} zoom={flyTo.zoom ?? 13} />
        )}

        {userPos && !demo && (
          <>
            <CircleMarker
              center={[userPos.lat, userPos.lng]}
              radius={40}
              pathOptions={{
                color: "#38bdf8",
                fillColor: "#38bdf8",
                fillOpacity: 0.08,
                weight: 1,
                opacity: 0.4,
              }}
            />
            <Marker position={[userPos.lat, userPos.lng]} icon={uIcon}>
              <Popup>You are here</Popup>
            </Marker>
          </>
        )}

        {pings.map((p) => {
          const opacity = pingOpacity(p.createdAt) * (demo ? 0.85 : 1);
          if (opacity <= 0) return null;
          return (
            <Marker
              key={p.id}
              position={[p.lat, p.lng]}
              icon={trooperIcon(p.type, opacity)}
              opacity={opacity}
            >
              <Popup>
                <div className="text-sm min-w-[140px]">
                  <div className="font-semibold text-gray-900">
                    {p.type === "moving" ? "Moving" : "Parked / Posted"}
                  </div>
                  <div className="text-gray-600 text-xs mt-0.5">
                    {ageLabel(p.createdAt)}
                    {p.anonymous ? " · anon" : ""}
                    {demo ? " · demo" : ""}
                  </div>
                  {p.note && (
                    <p className="mt-1 text-gray-800 text-xs italic">
                      &ldquo;{p.note}&rdquo;
                    </p>
                  )}
                  {!demo && (
                    <button
                      type="button"
                      className="mt-2 text-xs text-red-600 underline"
                      onClick={() => onFlag(p.id)}
                    >
                      Flag as inaccurate
                    </button>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}

        {showCameras && (
          <VisibleCameraLayer
            cameras={cameras}
            icon={cIcon}
            onViewportChange={onCameraViewport}
          />
        )}
      </MapContainer>
      {demo && (
        <div
          className="pointer-events-none absolute inset-0 z-[400] tp-demo-blur"
          aria-hidden
        />
      )}
    </div>
  );
}
