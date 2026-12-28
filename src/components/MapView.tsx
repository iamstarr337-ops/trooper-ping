"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, {
  GeoJSONSource,
  Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import { Ping, pingOpacity } from "@/lib/types";
import type { Camera } from "@/lib/cameras/types";
import type { PlaceResult } from "@/lib/places";
import { distanceKm } from "@/lib/geo";
import {
  loadMapStyle,
  type MapStyleId,
} from "@/lib/mapStyles";
import "maplibre-gl/dist/maplibre-gl.css";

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
  onCameraViewport?: (viewport: CameraViewport) => void;
  mapStyle: MapStyleId;
  heading?: number | null;
  followUser?: boolean;
  headingUp?: boolean;
  selectedPlace?: PlaceResult | null;
  onSelectPing?: (ping: Ping) => void;
  onSelectCamera?: (camera: Camera) => void;
  onUserPan?: () => void;
  onVisibleCameraCount?: (count: number) => void;
  pinDrop?: boolean;
  pinAnchor?: PinAnchor | null;
  onPinChange?: (lat: number, lng: number) => void;
  onLongPress?: (lat: number, lng: number) => void;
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
  const color = ping.type === "moving" ? "#f97316" : "#ef4444";
  el.className = "tp-ping-marker";
  el.style.opacity = String(opacity);
  el.innerHTML = `<div class="tp-ping-marker-core" style="background:${color}">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3l8 4v5c0 5-3.4 8.4-8 9-4.6-.6-8-4-8-9V7l8-4z" fill="#fff"/>
      <circle cx="12" cy="11" r="2.2" fill="${color}"/>
    </svg>
  </div>`;
  return el;
}

function userMarkerEl(): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "tp-user-marker";
  el.innerHTML = `<div class="tp-user-cone" data-cone></div><div class="tp-user-dot"></div>`;
  return el;
}

function placeMarkerEl(): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "tp-place-marker";
  el.innerHTML = `<div class="tp-place-pin"></div>`;
  return el;
}

function showPoisEarlier(map: MapLibreMap) {
  const ranges: Array<[string, number]> = [
    ["poi_r1", 13],
    ["poi_r7", 14],
    ["poi_r20", 15],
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

export default function MapView({
  center,
  userPos,
  pings,
  flyTo,
  cameras = [],
  showCameras = false,
  onCameraViewport,
  mapStyle,
  heading = null,
  followUser = false,
  headingUp = false,
  selectedPlace = null,
  onSelectPing,
  onSelectCamera,
  onUserPan,
  onVisibleCameraCount,
  pinDrop = false,
  pinAnchor = null,
  onPinChange,
  onLongPress,
}: MapViewProps) {
  const [pinLifted, setPinLifted] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pingMarkers = useRef<Marker[]>([]);
  const userMarker = useRef<Marker | null>(null);
  const placeMarker = useRef<Marker | null>(null);
  const camerasRef = useRef(cameras);
  const showCamerasRef = useRef(showCameras);
  const onViewportRef = useRef(onCameraViewport);
  const onSelectCameraRef = useRef(onSelectCamera);
  const onVisibleCountRef = useRef(onVisibleCameraCount);
  const onUserPanRef = useRef(onUserPan);
  const onPinChangeRef = useRef(onPinChange);
  const onLongPressRef = useRef(onLongPress);
  const pinDropRef = useRef(pinDrop);
  const swallowClickRef = useRef(false);
  const styleReady = useRef(false);

  camerasRef.current = cameras;
  showCamerasRef.current = showCameras;
  onViewportRef.current = onCameraViewport;
  onSelectCameraRef.current = onSelectCamera;
  onVisibleCountRef.current = onVisibleCameraCount;
  onUserPanRef.current = onUserPan;
  onPinChangeRef.current = onPinChange;
  onLongPressRef.current = onLongPress;
  pinDropRef.current = pinDrop;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [center.lng, center.lat],
      zoom: 12,
      attributionControl: { compact: true },
      dragRotate: true,
      pitchWithRotate: false,
    });
    mapRef.current = map;

    const emitViewport = () => {
      onViewportRef.current?.(cameraViewportFromMap(map));
    };

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleViewport = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(emitViewport, CAMERA_REFRESH_DEBOUNCE_MS);
    };

    map.on("load", () => {
      styleReady.current = true;
      showPoisEarlier(map);
      emitViewport();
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
      if (swallowClickRef.current) return;
      if (!pinDropRef.current) return;
      map.easeTo({
        center: [event.lngLat.lng, event.lngLat.lat],
        duration: 320,
      });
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
        const point = map.unproject([startX - rect.left, startY - rect.top]);
        try {
          navigator.vibrate?.(10);
        } catch {
          /* haptic is optional */
        }
        onLongPressRef.current?.(point.lat, point.lng);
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

    return () => {
      if (timer) clearTimeout(timer);
      clearPress();
      window.clearTimeout(swallowTimer);
      if (pinRaf) cancelAnimationFrame(pinRaf);
      canvasContainer.removeEventListener("pointerdown", onPointerDown);
      canvasContainer.removeEventListener("pointermove", onPointerMove);
      canvasContainer.removeEventListener("pointerup", onPointerEnd);
      canvasContainer.removeEventListener("pointercancel", onPointerEnd);
      canvasContainer.removeEventListener("contextmenu", onContextMenu);
      pingMarkers.current.forEach((m) => m.remove());
      pingMarkers.current = [];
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
          showPoisEarlier(map);
          syncCameraLayer(map);
        });
      } catch {
        if (!cancelled) {
          map.setStyle("https://tiles.openfreemap.org/styles/liberty");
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
      clusterRadius: 46,
      clusterMaxZoom: 13,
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
      if (showCameras) {
        onViewportRef.current?.(cameraViewportFromMap(map));
      }
    };
    if (map.isStyleLoaded()) apply();
    else map.once("style.load", apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameras, showCameras]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTo) return;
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
      const opacity = pingOpacity(ping.createdAt);
      if (opacity <= 0) continue;
      const el = pingMarkerEl(ping, opacity);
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
  }, [pings, onSelectPing]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!userPos) {
      userMarker.current?.remove();
      userMarker.current = null;
      return;
    }
    if (!userMarker.current) {
      userMarker.current = new maplibregl.Marker({
        element: userMarkerEl(),
        anchor: "center",
      })
        .setLngLat([userPos.lng, userPos.lat])
        .addTo(map);
    } else {
      userMarker.current.setLngLat([userPos.lng, userPos.lat]);
    }
    const cone = userMarker.current
      .getElement()
      .querySelector("[data-cone]") as HTMLElement | null;
    if (cone) {
      if (heading == null) {
        cone.style.opacity = "0";
      } else {
        cone.style.opacity = "1";
        const mapBearing = map.getBearing();
        cone.style.transform = `translate(-50%, -100%) rotate(${heading - mapBearing}deg)`;
      }
    }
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
    if (!map || !followUser || !userPos || pinDrop) return;
    map.easeTo({
      center: [userPos.lng, userPos.lat],
      bearing: headingUp && heading != null ? heading : map.getBearing(),
      duration: 450,
    });
  }, [followUser, headingUp, userPos, heading, pinDrop]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!headingUp && !pinDrop) {
      map.easeTo({ bearing: 0, duration: 400 });
    }
  }, [headingUp, pinDrop]);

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
            <svg width="46" height="56" viewBox="0 0 46 56" className="block">
              <path
                d="M23 1.5c-10.2 0-18.5 8.1-18.5 18.1 0 12.6 18.5 36.4 18.5 36.4s18.5-23.8 18.5-36.4C41.5 9.6 33.2 1.5 23 1.5z"
                fill="#e11d48"
                stroke="#fff"
                strokeWidth="2.5"
              />
              <circle cx="23" cy="19.2" r="6.2" fill="#fff" />
              <circle cx="23" cy="19.2" r="2.4" fill="#e11d48" />
            </svg>
          </div>
          <div className={`tp-pin-shadow ${pinLifted ? "is-up" : ""}`} />
        </div>
      )}
    </div>
  );
}
