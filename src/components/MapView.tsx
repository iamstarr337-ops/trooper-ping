"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, {
  GeoJSONSource,
  Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import { Ping, pingOpacity } from "@/lib/types";
import type { Camera } from "@/lib/cameras/types";
import type { EnforcementCamera } from "@/lib/enforcementCameras";
import type { PlaceResult } from "@/lib/places";
import type { NavRoute } from "@/lib/navigation";
import { BRAND_TEAL } from "@/lib/brand";
import { distanceKm } from "@/lib/geo";
import { metersBetween } from "@/lib/gpsSpeed";
import {
  GPS_CAMERA_EASE_MS,
  GPS_CAMERA_JITTER_M,
  GPS_HEADING_JITTER_DEG,
  GPS_MARKER_EASE_MS,
  GPS_MARKER_JITTER_M,
  GPS_TELEPORT_M,
  easeOutCubic,
  headingDelta,
  lerpHeading,
} from "@/lib/gpsMotion";
import {
  loadMapStyle,
  type MapStyleId,
} from "@/lib/mapStyles";
import "maplibre-gl/dist/maplibre-gl.css";
import { renderToStaticMarkup } from "react-dom/server";
import { Camera as CameraIcon, Gauge, MapPin, Shield } from "lucide-react";
import {
  addPoiIconImage,
  installPoiIcons,
  loadPoiIconImages,
  placeFromPoiFeature,
  POI_SYMBOL_LAYERS,
  queryPoiAtPoint,
} from "@/lib/poiIcons";
import type { HeatCell } from "@/lib/heatmapShared";
import { syncHeatmapLayer } from "@/lib/heatmapMap";
import {
  MAP_MAX_PITCH,
  VIEW_3D_PITCH,
  queryRoadAtPoint,
  syncMapScene,
} from "@/lib/mapScene";

const CAMERA_BOUNDS_PAD = 0.1;
const CAMERA_REFRESH_DEBOUNCE_MS = 175;
const MAX_VISIBLE_CAMERAS = 400;
const LONG_PRESS_MS = 520;
const LONG_PRESS_SLOP_PX = 12;
const PIN_EASE_MS = 420;
const PIN_JUMP_KM = 8;

export type PinAnchor =
  | {
      kind: "point";
      lat: number;
      lng: number;
      seq: number;
      minZoom?: number;
    }
  | {
      kind: "center";
      seq: number;
      minZoom?: number;
    };

export interface CameraViewport {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  lat: number;
  lng: number;
}

interface MapViewProps {
  center: { lat: number; lng: number };
  userPos: { lat: number; lng: number } | null;
  pings: Ping[];
  flyTo?: { lat: number; lng: number; zoom?: number } | null;
  cameras?: Camera[];
  showCameras?: boolean;
  enforcementCameras?: EnforcementCamera[];
  showEnforcementCameras?: boolean;
  onCameraViewport?: (viewport: CameraViewport) => void;
  mapStyle: MapStyleId;
  heading?: number | null;
  followUser?: boolean;
  headingUp?: boolean;
  /** Bumps when the user taps Locate so follow eases even after a tiny drift. */
  recenterToken?: number;
  selectedPlace?: PlaceResult | null;
  onSelectPing?: (ping: Ping) => void;
  onSelectCamera?: (camera: Camera) => void;
  onSelectEnforcement?: (camera: EnforcementCamera) => void;
  onSelectPlace?: (place: PlaceResult) => void;
  onUserPan?: () => void;
  onMapTap?: () => void;
  onVisibleCameraCount?: (count: number) => void;
  pinDrop?: boolean;
  pinAnchor?: PinAnchor | null;
  onPinChange?: (lat: number, lng: number) => void;
  onLongPress?: (
    lat: number,
    lng: number,
    meta?: { onRoad: boolean }
  ) => void;
  navRoutes?: NavRoute[];
  navActiveId?: string | null;
  navFitToken?: number;
  navOverview?: boolean;
  drivingCamera?: boolean;
  emphasisPingIds?: string[];
  onSelectNavRoute?: (id: string) => void;
  heatmapEnabled?: boolean;
  heatmapCells?: HeatCell[];
  heatmapDetail?: "low" | "full";
  view3d?: boolean;
  terrainEnabled?: boolean;
  mapillaryToken?: string | null;
  mapillaryCoverage?: boolean;
}

function cameraViewportFromMap(map: MapLibreMap): CameraViewport {
  const b = map.getBounds();
  const padLat = (b.getNorth() - b.getSouth()) * CAMERA_BOUNDS_PAD;
  const padLng = (b.getEast() - b.getWest()) * CAMERA_BOUNDS_PAD;
  const c = map.getCenter();
  return {
    minLat: b.getSouth() - padLat,
    maxLat: b.getNorth() + padLat,
    minLng: b.getWest() - padLng,
    maxLng: b.getEast() + padLng,
    lat: c.lat,
    lng: c.lng,
  };
}

function pingMarkerEl(ping: Ping, opacity: number): HTMLDivElement {
  const el = document.createElement("div");
  const speedCheck = ping.type === "speed_check";
  const delayed = ping.delayed === true;
  const color = delayed
    ? "#71717a"
    : speedCheck
      ? "#eab308"
      : ping.type === "moving"
        ? "#f97316"
        : "#ef4444";
  el.className = delayed ? "tp-ping-marker is-delayed" : "tp-ping-marker";
  el.style.opacity = String(delayed ? Math.min(opacity, 0.72) : opacity);
  const glyph = speedCheck
    ? renderToStaticMarkup(
        <Gauge size={15} strokeWidth={2} color="#fff" aria-hidden />
      )
    : renderToStaticMarkup(
        <Shield size={14} strokeWidth={2} color="#fff" aria-hidden />
      );
  el.innerHTML = `<div class="tp-ping-marker-core" style="background:${color}">
    ${glyph}
  </div>${
    delayed
      ? `<span class="tp-ping-marker-delay">15+ min ago</span>`
      : ""
  }`;
  return el;
}

function enforcementMarkerEl(): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "tp-enforce-marker";
  const glyph = renderToStaticMarkup(
    <CameraIcon size={14} strokeWidth={2.2} color="#111827" aria-hidden />
  );
  el.innerHTML = `<div class="tp-enforce-marker-core">${glyph}</div>`;
  return el;
}

function userMarkerEl(): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "tp-user-marker";
  el.innerHTML = `<div class="tp-user-cone" data-cone></div><div class="tp-user-dot"></div>`;
  return el;
}

function paintUserCone(
  markerEl: HTMLElement,
  headingValue: number | null,
  mapBearing: number
) {
  const cone = markerEl.querySelector("[data-cone]") as HTMLElement | null;
  if (!cone) return;
  if (headingValue == null || !Number.isFinite(headingValue)) {
    cone.style.opacity = "0";
    return;
  }
  cone.style.opacity = "1";
  cone.style.transform = `translate(-50%, -100%) rotate(${headingValue - mapBearing}deg)`;
}

function placeMarkerEl(): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "tp-place-marker";
  el.innerHTML = renderToStaticMarkup(
    <MapPin
      size={28}
      strokeWidth={2}
      color="#ffffff"
      fill="#10b981"
      aria-hidden
    />
  );
  return el;
}

/** MapLibre compact attribution starts expanded; keep only the ⓘ button until tapped. */
function collapseMapAttribution(map: MapLibreMap) {
  const attrib = map
    .getContainer()
    .querySelector<HTMLDetailsElement>("details.maplibregl-ctrl-attrib");
  if (!attrib) return;
  attrib.classList.add("maplibregl-compact");
  attrib.classList.remove("maplibregl-compact-show");
  attrib.removeAttribute("open");
  attrib.open = false;
  const button = attrib.querySelector(".maplibregl-ctrl-attrib-button");
  button?.setAttribute("aria-expanded", "false");
}

const poiCursorGen = new WeakMap<MapLibreMap, number>();

function bindPoiCursor(map: MapLibreMap, isPinDrop: () => boolean) {
  const gen = (poiCursorGen.get(map) ?? 0) + 1;
  poiCursorGen.set(map, gen);
  for (const id of POI_SYMBOL_LAYERS) {
    if (!map.getLayer(id)) continue;
    map.on("mouseenter", id, () => {
      if (poiCursorGen.get(map) !== gen) return;
      map.getCanvas().style.cursor = isPinDrop() ? "crosshair" : "pointer";
    });
    map.on("mouseleave", id, () => {
      if (poiCursorGen.get(map) !== gen) return;
      map.getCanvas().style.cursor = isPinDrop() ? "crosshair" : "";
    });
  }
}

function refreshPoiPresentation(
  map: MapLibreMap,
  isPinDrop: () => boolean
) {
  showPoisEarlier(map);
  bindPoiCursor(map, isPinDrop);
  void installPoiIcons(map);
}

function showPoisEarlier(map: MapLibreMap) {
  const ranges: Array<[string, number]> = [
    ["poi_r1", 13],
    ["poi_r7", 15],
    ["poi_r20", 16],
    ["poi_transit", 12],
  ];
  for (const [id, minzoom] of ranges) {
    if (map.getLayer(id)) {
      try {
        map.setLayerZoomRange(id, minzoom, 24);
      } catch {
        /* style may omit the layer */
      }
    }
  }
}

function camerasToGeoJson(cameras: Camera[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: cameras.map((cam) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [cam.lng, cam.lat] },
      properties: { id: cam.id },
    })),
  };
}

function routesToGeoJson(
  routes: NavRoute[],
  activeId: string | null | undefined
): GeoJSON.FeatureCollection {
  const ordered = [...routes].sort((a, b) => {
    const aActive = a.id === activeId ? 1 : 0;
    const bActive = b.id === activeId ? 1 : 0;
    return aActive - bActive;
  });
  return {
    type: "FeatureCollection",
    features: ordered.map((route) => ({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: route.geometry.coordinates,
      },
      properties: {
        id: route.id,
        active: route.id === activeId ? 1 : 0,
        traffic:
          route.id === activeId && (route.congestionSegments?.length || 0) > 0
            ? 1
            : 0,
      },
    })),
  };
}

function trafficToGeoJson(
  routes: NavRoute[],
  activeId: string | null | undefined
): GeoJSON.FeatureCollection {
  const active =
    routes.find((route) => route.id === activeId) ?? routes[0] ?? null;
  const segments = active?.congestionSegments || [];
  return {
    type: "FeatureCollection",
    features: segments.map((segment, index) => ({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: segment.coordinates,
      },
      properties: {
        id: active?.id ?? "",
        congestion: segment.congestion,
        index,
      },
    })),
  };
}

function ensureNavLayers(
  map: MapLibreMap,
  data: GeoJSON.FeatureCollection,
  traffic: GeoJSON.FeatureCollection
) {
  const existing = map.getSource("tp-nav-routes") as GeoJSONSource | undefined;
  const trafficSource = map.getSource("tp-nav-traffic") as
    | GeoJSONSource
    | undefined;
  if (existing) {
    existing.setData(data);
    if (trafficSource) {
      trafficSource.setData(traffic);
    } else if (map.isStyleLoaded()) {
      map.addSource("tp-nav-traffic", { type: "geojson", data: traffic });
      if (!map.getLayer("tp-route-traffic")) {
        map.addLayer({
          id: "tp-route-traffic",
          type: "line",
          source: "tp-nav-traffic",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": [
              "match",
              ["get", "congestion"],
              "low",
              "#34d399",
              "moderate",
              "#fbbf24",
              "heavy",
              "#f97316",
              "severe",
              "#ef4444",
              BRAND_TEAL,
            ],
            "line-width": 6.5,
            "line-opacity": 1,
          },
        });
      }
    }
    return;
  }
  if (!map.isStyleLoaded()) return;
  map.addSource("tp-nav-routes", { type: "geojson", data });
  map.addSource("tp-nav-traffic", { type: "geojson", data: traffic });
  const before = map.getLayer("tp-camera-clusters")
    ? "tp-camera-clusters"
    : undefined;
  map.addLayer(
    {
      id: "tp-route-casing",
      type: "line",
      source: "tp-nav-routes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": [
          "case",
          ["==", ["get", "active"], 1],
          "#041018",
          "#0f172a",
        ],
        "line-width": ["case", ["==", ["get", "active"], 1], 12, 8],
        "line-opacity": 0.92,
      },
    },
    before
  );
  map.addLayer(
    {
      id: "tp-route-line",
      type: "line",
      source: "tp-nav-routes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": [
          "case",
          ["==", ["get", "active"], 1],
          BRAND_TEAL,
          "#94a3b8",
        ],
        "line-width": ["case", ["==", ["get", "active"], 1], 6.5, 4],
        "line-opacity": [
          "case",
          ["==", ["get", "traffic"], 1],
          0,
          ["==", ["get", "active"], 1],
          1,
          0.85,
        ],
      },
    },
    before
  );
  map.addLayer(
    {
      id: "tp-route-traffic",
      type: "line",
      source: "tp-nav-traffic",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": [
          "match",
          ["get", "congestion"],
          "low",
          "#34d399",
          "moderate",
          "#fbbf24",
          "heavy",
          "#f97316",
          "severe",
          "#ef4444",
          BRAND_TEAL,
        ],
        "line-width": 6.5,
        "line-opacity": 1,
      },
    },
    before
  );
}

export default function MapView({
  center,
  userPos,
  pings,
  flyTo,
  cameras = [],
  showCameras = false,
  enforcementCameras = [],
  showEnforcementCameras = true,
  onCameraViewport,
  mapStyle,
  heading = null,
  followUser = false,
  headingUp = false,
  recenterToken = 0,
  selectedPlace = null,
  onSelectPing,
  onSelectCamera,
  onSelectEnforcement,
  onSelectPlace,
  onUserPan,
  onMapTap,
  onVisibleCameraCount,
  pinDrop = false,
  pinAnchor = null,
  onPinChange,
  onLongPress,
  navRoutes = [],
  navActiveId = null,
  navFitToken = 0,
  navOverview = false,
  drivingCamera = false,
  emphasisPingIds = [],
  onSelectNavRoute,
  heatmapEnabled = false,
  heatmapCells = [],
  heatmapDetail = "low",
  view3d = false,
  terrainEnabled = false,
  mapillaryToken = null,
  mapillaryCoverage = false,
}: MapViewProps) {
  const [pinLifted, setPinLifted] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pingMarkers = useRef<Marker[]>([]);
  const enforcementMarkers = useRef<Marker[]>([]);
  const userMarker = useRef<Marker | null>(null);
  const placeMarker = useRef<Marker | null>(null);
  const camerasRef = useRef(cameras);
  const showCamerasRef = useRef(showCameras);
  const onViewportRef = useRef(onCameraViewport);
  const onSelectCameraRef = useRef(onSelectCamera);
  const onSelectEnforcementRef = useRef(onSelectEnforcement);
  const enforcementCamerasRef = useRef(enforcementCameras);
  const showEnforcementRef = useRef(showEnforcementCameras);
  const onSelectPlaceRef = useRef(onSelectPlace);
  const onVisibleCountRef = useRef(onVisibleCameraCount);
  const onUserPanRef = useRef(onUserPan);
  const onMapTapRef = useRef(onMapTap);
  const onPinChangeRef = useRef(onPinChange);
  const onLongPressRef = useRef(onLongPress);
  const onSelectNavRouteRef = useRef(onSelectNavRoute);
  const pinDropRef = useRef(pinDrop);
  const navRoutesRef = useRef(navRoutes);
  const navActiveIdRef = useRef(navActiveId);
  const drivingCameraRef = useRef(drivingCamera);
  const heatmapEnabledRef = useRef(heatmapEnabled);
  const heatmapCellsRef = useRef(heatmapCells);
  const heatmapDetailRef = useRef(heatmapDetail);
  const view3dRef = useRef(view3d);
  const terrainEnabledRef = useRef(terrainEnabled);
  const mapillaryTokenRef = useRef(mapillaryToken);
  const mapillaryCoverageRef = useRef(mapillaryCoverage);
  const mapStyleRef = useRef(mapStyle);
  const wasDriving = useRef(false);
  const swallowClickRef = useRef(false);
  const styleReady = useRef(false);
  const followUserRef = useRef(followUser);
  const userPosRef = useRef(userPos);
  const flyToRef = useRef(flyTo);
  const followCmd = useRef<{ lat: number; lng: number; bearing: number } | null>(
    null
  );
  const seenRecenter = useRef(0);
  const motionRef = useRef<{
    desired: { lat: number; lng: number } | null;
    desiredHeading: number | null;
    display: { lat: number; lng: number } | null;
    displayHeading: number | null;
    posAnim: {
      from: { lat: number; lng: number };
      to: { lat: number; lng: number };
      start: number;
      duration: number;
    } | null;
    headAnim: { from: number; to: number; start: number; duration: number } | null;
    raf: number;
  }>({
    desired: null,
    desiredHeading: null,
    display: null,
    displayHeading: null,
    posAnim: null,
    headAnim: null,
    raf: 0,
  });
  followUserRef.current = followUser;
  userPosRef.current = userPos;
  flyToRef.current = flyTo;

  const paintMotion = (map: MapLibreMap) => {
    const motion = motionRef.current;
    if (!motion.display) return;
    if (!userMarker.current) {
      userMarker.current = new maplibregl.Marker({
        element: userMarkerEl(),
        anchor: "center",
      })
        .setLngLat([motion.display.lng, motion.display.lat])
        .addTo(map);
    } else {
      userMarker.current.setLngLat([motion.display.lng, motion.display.lat]);
    }
    paintUserCone(
      userMarker.current.getElement(),
      motion.displayHeading,
      map.getBearing()
    );
  };

  const startMotionRef = useRef<(() => void) | null>(null);
  if (startMotionRef.current == null) {
    startMotionRef.current = () => {
      if (motionRef.current.raf) return;
      const step = (now: number) => {
        const motion = motionRef.current;
        motion.raf = 0;
        const map = mapRef.current;
        const desired = motion.desired;
        if (!map || !desired) {
          if (!desired) {
            userMarker.current?.remove();
            userMarker.current = null;
            motion.display = null;
            motion.displayHeading = null;
            motion.posAnim = null;
            motion.headAnim = null;
          }
          return;
        }

        const target = motion.posAnim?.to ?? motion.display;
        const distFromTarget = target
          ? metersBetween(target.lat, target.lng, desired.lat, desired.lng)
          : Infinity;
        const distFromDisplay = motion.display
          ? metersBetween(
              motion.display.lat,
              motion.display.lng,
              desired.lat,
              desired.lng
            )
          : Infinity;

        let snapped = false;
        if (!motion.display || distFromDisplay > GPS_TELEPORT_M) {
          motion.display = { lat: desired.lat, lng: desired.lng };
          motion.posAnim = null;
          snapped = true;
        } else if (distFromTarget >= GPS_MARKER_JITTER_M) {
          motion.posAnim = {
            from: { lat: motion.display.lat, lng: motion.display.lng },
            to: { lat: desired.lat, lng: desired.lng },
            start: now,
            duration: GPS_MARKER_EASE_MS,
          };
        }

        if (motion.posAnim) {
          const raw = (now - motion.posAnim.start) / motion.posAnim.duration;
          const done = raw >= 1;
          const t = done ? 1 : easeOutCubic(raw);
          motion.display = {
            lat:
              motion.posAnim.from.lat +
              (motion.posAnim.to.lat - motion.posAnim.from.lat) * t,
            lng:
              motion.posAnim.from.lng +
              (motion.posAnim.to.lng - motion.posAnim.from.lng) * t,
          };
          if (done) motion.posAnim = null;
        }

        const wantHeading = motion.desiredHeading;
        if (wantHeading == null) {
          motion.displayHeading = null;
          motion.headAnim = null;
        } else if (snapped || motion.displayHeading == null) {
          motion.displayHeading = wantHeading;
          motion.headAnim = null;
        } else {
          const headTarget = motion.headAnim?.to ?? motion.displayHeading;
          if (Math.abs(headingDelta(headTarget, wantHeading)) >= 0.8) {
            motion.headAnim = {
              from: motion.displayHeading,
              to: wantHeading,
              start: now,
              duration: GPS_MARKER_EASE_MS,
            };
          }
          if (motion.headAnim) {
            const raw = (now - motion.headAnim.start) / motion.headAnim.duration;
            const done = raw >= 1;
            motion.displayHeading = lerpHeading(
              motion.headAnim.from,
              motion.headAnim.to,
              done ? 1 : easeOutCubic(raw)
            );
            if (done) motion.headAnim = null;
          }
        }

        paintMotion(map);
        if (motion.posAnim || motion.headAnim) {
          motion.raf = requestAnimationFrame(step);
        }
      };
      step(performance.now());
    };
  }

  camerasRef.current = cameras;
  showCamerasRef.current = showCameras;
  onViewportRef.current = onCameraViewport;
  onSelectCameraRef.current = onSelectCamera;
  onSelectEnforcementRef.current = onSelectEnforcement;
  enforcementCamerasRef.current = enforcementCameras;
  showEnforcementRef.current = showEnforcementCameras;
  onSelectPlaceRef.current = onSelectPlace;
  onVisibleCountRef.current = onVisibleCameraCount;
  onUserPanRef.current = onUserPan;
  onMapTapRef.current = onMapTap;
  onPinChangeRef.current = onPinChange;
  onLongPressRef.current = onLongPress;
  onSelectNavRouteRef.current = onSelectNavRoute;
  pinDropRef.current = pinDrop;
  navRoutesRef.current = navRoutes;
  navActiveIdRef.current = navActiveId;
  drivingCameraRef.current = drivingCamera;
  heatmapEnabledRef.current = heatmapEnabled;
  heatmapCellsRef.current = heatmapCells;
  heatmapDetailRef.current = heatmapDetail;
  view3dRef.current = view3d;
  terrainEnabledRef.current = terrainEnabled;
  mapillaryTokenRef.current = mapillaryToken;
  mapillaryCoverageRef.current = mapillaryCoverage;
  mapStyleRef.current = mapStyle;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [center.lng, center.lat],
      zoom: 12,
      attributionControl: false,
      dragRotate: true,
      pitchWithRotate: true,
      touchPitch: true,
      maxPitch: MAP_MAX_PITCH,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true }));
    collapseMapAttribution(map);
    map.touchPitch.enable();
    map.touchZoomRotate.enable();
    map.dragRotate.enable();
    mapRef.current = map;

    const emitViewport = () => {
      onViewportRef.current?.(cameraViewportFromMap(map));
    };

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleViewport = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(emitViewport, CAMERA_REFRESH_DEBOUNCE_MS);
    };

    map.on("styleimagemissing", (event) => {
      const id = event.id;
      if (!id.startsWith("tp-poi-")) return;
      if (addPoiIconImage(map, id)) return;
      void loadPoiIconImages().then(() => {
        addPoiIconImage(map, id);
      });
    });
    void loadPoiIconImages();

    map.on("load", () => {
      styleReady.current = true;
      refreshPoiPresentation(map, () => pinDropRef.current);
      syncHeatmapLayer(map, {
        enabled: heatmapEnabledRef.current,
        cells: heatmapCellsRef.current,
        detail: heatmapDetailRef.current,
      });
      syncMapScene(map, {
        view3d: view3dRef.current,
        terrain: terrainEnabledRef.current,
        mapStyle: mapStyleRef.current,
        mapillaryToken: mapillaryTokenRef.current,
        mapillaryCoverage: mapillaryCoverageRef.current,
      });
      emitViewport();
      collapseMapAttribution(map);
    });
    map.on("moveend", scheduleViewport);
    map.on("zoomend", scheduleViewport);
    map.on("dragstart", () => {
      clearPress();
      onUserPanRef.current?.();
    });

    const emitPin = () => {
      if (!pinDropRef.current) return;
      const c = map.getCenter();
      onPinChangeRef.current?.(c.lat, c.lng);
    };
    let pinRaf = 0;
    map.on("movestart", () => {
      if (pinDropRef.current) setPinLifted(true);
    });
    map.on("move", () => {
      if (!pinDropRef.current || pinRaf) return;
      pinRaf = requestAnimationFrame(() => {
        pinRaf = 0;
        emitPin();
      });
    });
    map.on("moveend", () => {
      if (pinRaf) {
        cancelAnimationFrame(pinRaf);
        pinRaf = 0;
      }
      setPinLifted(false);
      emitPin();
    });

    map.on("click", "tp-camera-clusters", (e) => {
      if (pinDropRef.current || swallowClickRef.current) return;
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== "Point") return;
      const clusterId = feature.properties?.cluster_id as number | undefined;
      const source = map.getSource("tp-cameras") as GeoJSONSource | undefined;
      if (clusterId == null || !source) return;
      source.getClusterExpansionZoom(clusterId).then((zoom) => {
        const coords = feature.geometry.type === "Point"
          ? (feature.geometry.coordinates as [number, number])
          : null;
        if (!coords) return;
        map.easeTo({ center: coords, zoom });
      }).catch(() => undefined);
    });

    map.on("click", "tp-camera-point", (e) => {
      if (pinDropRef.current || swallowClickRef.current) return;
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (!id) return;
      const cam = camerasRef.current.find((c) => c.id === id);
      if (cam) onSelectCameraRef.current?.(cam);
    });

    map.on("click", (event) => {
      if (swallowClickRef.current || pinDropRef.current) return;
      if (!map.getLayer("tp-route-line") || !onSelectNavRouteRef.current) return;
      const layers = ["tp-route-line"];
      if (map.getLayer("tp-route-traffic")) layers.push("tp-route-traffic");
      const hits = map.queryRenderedFeatures(event.point, { layers });
      const id = hits[0]?.properties?.id;
      if (id == null) return;
      onSelectNavRouteRef.current(String(id));
    });

    map.on("click", (event) => {
      if (swallowClickRef.current) return;
      if (pinDropRef.current) {
        map.easeTo({
          center: [event.lngLat.lng, event.lngLat.lat],
          duration: 320,
        });
        return;
      }
      const cameraLayers = ["tp-camera-clusters", "tp-camera-point"].filter(
        (id) => map.getLayer(id)
      );
      if (
        cameraLayers.length > 0 &&
        map.queryRenderedFeatures(event.point, { layers: cameraLayers }).length >
          0
      ) {
        return;
      }
      const poi = queryPoiAtPoint(map, event.point);
      if (poi) {
        const place = placeFromPoiFeature(poi);
        if (place) {
          onSelectPlaceRef.current?.(place);
          return;
        }
      }
      onMapTapRef.current?.();
    });

    const canvasContainer = map.getCanvasContainer();
    const activePointers = new Set<number>();
    let press: { id: number; x: number; y: number; timer: number } | null = null;
    let swallowTimer = 0;

    function clearPress() {
      if (!press) return;
      window.clearTimeout(press.timer);
      press = null;
    }

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("a, button, input, textarea")) return;
      activePointers.add(event.pointerId);
      if (activePointers.size > 1) {
        clearPress();
        return;
      }
      if (event.pointerType === "mouse" && event.button !== 0) return;
      clearPress();
      const startX = event.clientX;
      const startY = event.clientY;
      const timer = window.setTimeout(() => {
        press = null;
        swallowClickRef.current = true;
        window.clearTimeout(swallowTimer);
        swallowTimer = window.setTimeout(() => {
          swallowClickRef.current = false;
        }, 450);
        const rect = map.getCanvas().getBoundingClientRect();
        const screen = { x: startX - rect.left, y: startY - rect.top };
        const point = map.unproject([screen.x, screen.y]);
        try {
          navigator.vibrate?.(10);
        } catch {
          /* haptic is optional */
        }
        onLongPressRef.current?.(point.lat, point.lng, {
          onRoad: queryRoadAtPoint(map, screen),
        });
      }, LONG_PRESS_MS);
      press = { id: event.pointerId, x: startX, y: startY, timer };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      if (
        Math.hypot(event.clientX - press.x, event.clientY - press.y) >
        LONG_PRESS_SLOP_PX
      ) {
        clearPress();
      }
    };

    const onPointerEnd = (event: PointerEvent) => {
      activePointers.delete(event.pointerId);
      if (press && event.pointerId === press.id) clearPress();
    };

    const onContextMenu = (event: Event) => {
      event.preventDefault();
    };

    canvasContainer.addEventListener("pointerdown", onPointerDown);
    canvasContainer.addEventListener("pointermove", onPointerMove);
    canvasContainer.addEventListener("pointerup", onPointerEnd);
    canvasContainer.addEventListener("pointercancel", onPointerEnd);
    canvasContainer.addEventListener("contextmenu", onContextMenu);
    map.on("wheel", clearPress);

    map.on("mouseenter", "tp-camera-clusters", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "tp-camera-clusters", () => {
      map.getCanvas().style.cursor = pinDropRef.current ? "crosshair" : "";
    });
    map.on("mouseenter", "tp-camera-point", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "tp-camera-point", () => {
      map.getCanvas().style.cursor = pinDropRef.current ? "crosshair" : "";
    });

    const motion = motionRef.current;
    const syncCone = () => {
      const marker = userMarker.current;
      if (!motion.display || !marker) return;
      paintUserCone(marker.getElement(), motion.displayHeading, map.getBearing());
    };
    map.on("move", syncCone);

    return () => {
      if (timer) clearTimeout(timer);
      clearPress();
      window.clearTimeout(swallowTimer);
      if (pinRaf) cancelAnimationFrame(pinRaf);
      if (motion.raf) cancelAnimationFrame(motion.raf);
      motion.raf = 0;
      map.off("move", syncCone);
      canvasContainer.removeEventListener("pointerdown", onPointerDown);
      canvasContainer.removeEventListener("pointermove", onPointerMove);
      canvasContainer.removeEventListener("pointerup", onPointerEnd);
      canvasContainer.removeEventListener("pointercancel", onPointerEnd);
      canvasContainer.removeEventListener("contextmenu", onContextMenu);
      pingMarkers.current.forEach((m) => m.remove());
      pingMarkers.current = [];
      enforcementMarkers.current.forEach((m) => m.remove());
      enforcementMarkers.current = [];
      userMarker.current?.remove();
      userMarker.current = null;
      placeMarker.current?.remove();
      placeMarker.current = null;
      map.remove();
      mapRef.current = null;
      styleReady.current = false;
    };
    // Initial center only; later moves use flyTo / follow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;
    (async () => {
      try {
        const style = await loadMapStyle(mapStyle);
        if (cancelled) return;
        map.setStyle(style as maplibregl.StyleSpecification | string);
        map.once("style.load", () => {
          if (cancelled) return;
          styleReady.current = true;
          refreshPoiPresentation(map, () => pinDropRef.current);
          syncCameraLayer(map);
          syncHeatmapLayer(map, {
            enabled: heatmapEnabledRef.current,
            cells: heatmapCellsRef.current,
            detail: heatmapDetailRef.current,
          });
          ensureNavLayers(
            map,
            routesToGeoJson(navRoutesRef.current, navActiveIdRef.current),
            trafficToGeoJson(navRoutesRef.current, navActiveIdRef.current)
          );
          syncMapScene(map, {
            view3d: view3dRef.current,
            terrain: terrainEnabledRef.current,
            mapStyle: mapStyleRef.current,
            mapillaryToken: mapillaryTokenRef.current,
            mapillaryCoverage: mapillaryCoverageRef.current,
          });
          collapseMapAttribution(map);
        });
      } catch {
        if (!cancelled) {
          map.setStyle("https://tiles.openfreemap.org/styles/liberty");
          map.once("style.load", () => {
            if (!cancelled) {
              refreshPoiPresentation(map, () => pinDropRef.current);
              syncHeatmapLayer(map, {
                enabled: heatmapEnabledRef.current,
                cells: heatmapCellsRef.current,
                detail: heatmapDetailRef.current,
              });
              syncMapScene(map, {
                view3d: view3dRef.current,
                terrain: terrainEnabledRef.current,
                mapStyle: mapStyleRef.current,
                mapillaryToken: mapillaryTokenRef.current,
                mapillaryCoverage: mapillaryCoverageRef.current,
              });
              collapseMapAttribution(map);
            }
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // syncCameraLayer closes over latest refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapStyle]);

  function syncCameraLayer(map: MapLibreMap) {
    const visible = showCamerasRef.current
      ? camerasRef.current.slice(0, MAX_VISIBLE_CAMERAS)
      : [];
    onVisibleCountRef.current?.(
      showCamerasRef.current ? camerasRef.current.length : 0
    );
    const data = camerasToGeoJson(visible);
    const existing = map.getSource("tp-cameras") as GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data);
      return;
    }
    if (!map.isStyleLoaded()) return;
    map.addSource("tp-cameras", {
      type: "geojson",
      data,
      cluster: true,
      clusterRadius: 48,
      clusterMaxZoom: 11,
    });
    map.addLayer({
      id: "tp-camera-clusters",
      type: "circle",
      source: "tp-cameras",
      filter: ["has", "point_count"],
      paint: {
        "circle-color": "#1e293b",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
        "circle-radius": [
          "step",
          ["get", "point_count"],
          16,
          12,
          20,
          30,
          24,
        ],
      },
    });
    map.addLayer({
      id: "tp-camera-cluster-count",
      type: "symbol",
      source: "tp-cameras",
      filter: ["has", "point_count"],
      layout: {
        "text-field": ["get", "point_count_abbreviated"],
        "text-size": 11,
        "text-font": ["Noto Sans Regular"],
      },
      paint: { "text-color": "#f8fafc" },
    });
    map.addLayer({
      id: "tp-camera-point",
      type: "circle",
      source: "tp-cameras",
      filter: ["!", ["has", "point_count"]],
      paint: {
        "circle-color": "#334155",
        "circle-radius": 8,
        "circle-stroke-width": 2,
        "circle-stroke-color": "#ffffff",
      },
    });
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      syncCameraLayer(map);
      onViewportRef.current?.(cameraViewportFromMap(map));
    };
    if (map.isStyleLoaded()) apply();
    else map.once("style.load", apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameras, showCameras]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      syncHeatmapLayer(map, {
        enabled: heatmapEnabled,
        cells: heatmapCells,
        detail: heatmapDetail,
      });
    };
    if (map.isStyleLoaded()) apply();
    else map.once("style.load", apply);
    return () => {
      map.off("style.load", apply);
    };
  }, [heatmapEnabled, heatmapCells, heatmapDetail]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      syncMapScene(map, {
        view3d,
        terrain: terrainEnabled,
        mapStyle,
        mapillaryToken,
        mapillaryCoverage,
      });
      collapseMapAttribution(map);
    };
    if (map.isStyleLoaded()) apply();
    else map.once("style.load", apply);
    return () => {
      map.off("style.load", apply);
    };
  }, [view3d, terrainEnabled, mapStyle, mapillaryToken, mapillaryCoverage]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || drivingCamera || followUser) return;
    map.easeTo({
      pitch: view3d ? VIEW_3D_PITCH : 0,
      duration: 520,
    });
  }, [view3d, drivingCamera, followUser]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      ensureNavLayers(
        map,
        routesToGeoJson(navRoutes, navActiveId),
        trafficToGeoJson(navRoutes, navActiveId)
      );
    };
    if (map.isStyleLoaded()) apply();
    else map.once("style.load", apply);
    return () => {
      map.off("style.load", apply);
    };
  }, [navRoutes, navActiveId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || navFitToken <= 0 || drivingCamera) return;
    const route =
      navRoutes.find((item) => item.id === navActiveId) ?? navRoutes[0];
    const coords = route?.geometry.coordinates;
    if (!coords || coords.length < 2) return;
    const bounds = new maplibregl.LngLatBounds(coords[0], coords[0]);
    for (const coord of coords) bounds.extend(coord);
    const fit = () => {
      map.fitBounds(bounds, {
        padding: {
          top: 150,
          bottom: navOverview ? 210 : 250,
          left: 36,
          right: 56,
        },
        duration: 700,
        maxZoom: navOverview ? 15.5 : 16,
        pitch: 0,
      });
    };
    if (map.isStyleLoaded()) fit();
    else map.once("load", fit);
  }, [navFitToken, navRoutes, navActiveId, drivingCamera, navOverview]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTo) return;
    const pos = userPosRef.current;
    if (
      followUserRef.current &&
      pos &&
      distanceKm(pos.lat, pos.lng, flyTo.lat, flyTo.lng) < 0.05
    ) {
      return;
    }
    map.easeTo({
      center: [flyTo.lng, flyTo.lat],
      zoom: flyTo.zoom ?? Math.max(map.getZoom(), 13),
      duration: 700,
    });
  }, [flyTo]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    pingMarkers.current.forEach((m) => m.remove());
    pingMarkers.current = [];
    for (const ping of pings) {
      const opacity = pingOpacity(ping.freshAt || ping.createdAt);
      if (opacity <= 0) continue;
      const el = pingMarkerEl(ping, opacity);
      if (emphasisPingIds.includes(ping.id)) el.classList.add("is-on-route");
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        if (swallowClickRef.current || pinDropRef.current) return;
        onSelectPing?.(ping);
      });
      el.style.pointerEvents = pinDropRef.current ? "none" : "auto";
      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([ping.lng, ping.lat])
        .addTo(map);
      pingMarkers.current.push(marker);
    }
  }, [pings, onSelectPing, emphasisPingIds]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    enforcementMarkers.current.forEach((m) => m.remove());
    enforcementMarkers.current = [];
    if (!showEnforcementCameras) return;
    for (const camera of enforcementCameras) {
      const el = enforcementMarkerEl();
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        if (swallowClickRef.current || pinDropRef.current) return;
        onSelectEnforcement?.(camera);
      });
      el.style.pointerEvents = pinDropRef.current ? "none" : "auto";
      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([camera.lng, camera.lat])
        .addTo(map);
      enforcementMarkers.current.push(marker);
    }
  }, [enforcementCameras, showEnforcementCameras, onSelectEnforcement]);

  useEffect(() => {
    motionRef.current.desired = userPos;
    motionRef.current.desiredHeading = heading ?? null;
    startMotionRef.current?.();
  }, [userPos, heading]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!selectedPlace) {
      placeMarker.current?.remove();
      placeMarker.current = null;
      return;
    }
    if (!placeMarker.current) {
      placeMarker.current = new maplibregl.Marker({
        element: placeMarkerEl(),
        anchor: "bottom",
      })
        .setLngLat([selectedPlace.lng, selectedPlace.lat])
        .addTo(map);
    } else {
      placeMarker.current.setLngLat([selectedPlace.lng, selectedPlace.lat]);
    }
  }, [selectedPlace]);

  useEffect(() => {
    const map = mapRef.current;
    const driving = drivingCamera && !pinDrop;
    if (!map || !followUser || !userPos || pinDrop) {
      if (!followUser || pinDrop) followCmd.current = null;
      if (map && !driving && wasDriving.current) {
        wasDriving.current = false;
        map.easeTo({
          pitch: view3dRef.current ? VIEW_3D_PITCH : 0,
          padding: { top: 0, bottom: 0, left: 0, right: 0 },
          duration: 420,
        });
      }
      return;
    }
    const nextBearing =
      headingUp && heading != null ? heading : headingUp ? map.getBearing() : 0;
    const prev = followCmd.current;
    const distM = prev
      ? metersBetween(prev.lat, prev.lng, userPos.lat, userPos.lng)
      : Infinity;
    const bearingDelta = prev
      ? Math.abs(headingDelta(prev.bearing, nextBearing))
      : 180;
    const forceRecenter = recenterToken !== seenRecenter.current;
    const enteredDrive = driving && !wasDriving.current;
    const justEngaged = !prev || forceRecenter || enteredDrive;
    const desiredPitch = driving ? 54 : view3dRef.current ? VIEW_3D_PITCH : 0;
    if (
      !justEngaged &&
      distM < GPS_CAMERA_JITTER_M &&
      bearingDelta < GPS_HEADING_JITTER_DEG &&
      Math.abs(map.getPitch() - desiredPitch) < 2
    ) {
      return;
    }
    const camera = map.getCenter();
    const travelM = metersBetween(camera.lat, camera.lng, userPos.lat, userPos.lng);
    const duration =
      travelM > 30_000 ? 0 : travelM > GPS_TELEPORT_M ? 640 : GPS_CAMERA_EASE_MS;
    let zoom: number | undefined;
    const fly = flyToRef.current;
    if (driving && justEngaged) {
      zoom = 17.15;
    } else if (
      justEngaged &&
      fly?.zoom != null &&
      distanceKm(userPos.lat, userPos.lng, fly.lat, fly.lng) < 0.08
    ) {
      zoom = fly.zoom;
    }
    seenRecenter.current = recenterToken;
    wasDriving.current = driving;
    followCmd.current = {
      lat: userPos.lat,
      lng: userPos.lng,
      bearing: nextBearing,
    };
    map.easeTo({
      center: [userPos.lng, userPos.lat],
      bearing: nextBearing,
      pitch: desiredPitch,
      padding: driving
        ? { top: 168, bottom: 36, left: 0, right: 0 }
        : { top: 0, bottom: 0, left: 0, right: 0 },
      ...(zoom != null ? { zoom } : {}),
      duration,
      easing: easeOutCubic,
    });
  }, [
    followUser,
    headingUp,
    userPos,
    heading,
    pinDrop,
    recenterToken,
    drivingCamera,
    view3d,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!headingUp && !pinDrop && !followUser && !drivingCamera) {
      map.easeTo({ bearing: 0, duration: 400 });
    }
  }, [headingUp, pinDrop, followUser, drivingCamera]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (pinDrop) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
    map.getCanvas().style.cursor = pinDrop ? "crosshair" : "";
    if (!pinDrop) {
      setPinLifted(false);
      return;
    }

    const applyAnchor = () => {
      if (!pinAnchor || pinAnchor.kind === "center") {
        const zoom = map.getZoom();
        const minZoom = pinAnchor?.minZoom;
        if (minZoom != null && zoom < minZoom) {
          map.easeTo({ zoom: minZoom, duration: PIN_EASE_MS });
        }
        const c = map.getCenter();
        onPinChangeRef.current?.(c.lat, c.lng);
        return;
      }
      const zoom = map.getZoom();
      const nextZoom =
        pinAnchor.minZoom != null ? Math.max(zoom, pinAnchor.minZoom) : zoom;
      const current = map.getCenter();
      const dist = distanceKm(
        current.lat,
        current.lng,
        pinAnchor.lat,
        pinAnchor.lng
      );
      map.easeTo({
        center: [pinAnchor.lng, pinAnchor.lat],
        zoom: nextZoom,
        duration: dist > PIN_JUMP_KM ? 0 : PIN_EASE_MS,
      });
      onPinChangeRef.current?.(pinAnchor.lat, pinAnchor.lng);
    };

    if (map.loaded()) applyAnchor();
    else map.once("load", applyAnchor);
    return () => {
      map.off("load", applyAnchor);
    };
  }, [pinDrop, pinAnchor]);

  useEffect(() => {
    const allow = pinDrop ? "none" : "auto";
    for (const marker of pingMarkers.current) {
      marker.getElement().style.pointerEvents = allow;
    }
    for (const marker of enforcementMarkers.current) {
      marker.getElement().style.pointerEvents = allow;
    }
    if (userMarker.current) {
      userMarker.current.getElement().style.pointerEvents = allow;
    }
    if (placeMarker.current) {
      placeMarker.current.getElement().style.pointerEvents = allow;
    }
  }, [pinDrop, pings, userPos, selectedPlace]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {pinDrop && (
        <div className="tp-pin-anchor" data-testid="pin-drop-target" aria-hidden>
          <div className={`tp-pin-float ${pinLifted ? "is-up" : ""}`}>
            <MapPin
              size={52}
              strokeWidth={2}
              color="#ffffff"
              fill="#e11d48"
              className="block"
              aria-hidden
            />
          </div>
          <div className={`tp-pin-shadow ${pinLifted ? "is-up" : ""}`} />
        </div>
      )}
    </div>
  );
}
