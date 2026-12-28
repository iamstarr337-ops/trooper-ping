"use client";

import { useEffect, useRef } from "react";
import maplibregl, {
  GeoJSONSource,
  Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import { Ping, pingOpacity } from "@/lib/types";
import type { Camera } from "@/lib/cameras/types";
import type { PlaceResult } from "@/lib/places";
import {
  loadMapStyle,
  type MapStyleId,
} from "@/lib/mapStyles";
import "maplibre-gl/dist/maplibre-gl.css";

const CAMERA_BOUNDS_PAD = 0.1;
const CAMERA_REFRESH_DEBOUNCE_MS = 175;
const MAX_VISIBLE_CAMERAS = 400;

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
  demo?: boolean;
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
  demo = false,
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
}: MapViewProps) {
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
  const styleReady = useRef(false);

  camerasRef.current = cameras;
  showCamerasRef.current = showCameras;
  onViewportRef.current = onCameraViewport;
  onSelectCameraRef.current = onSelectCamera;
  onVisibleCountRef.current = onVisibleCameraCount;
  onUserPanRef.current = onUserPan;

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
    map.on("dragstart", () => onUserPanRef.current?.());

    map.on("click", "tp-camera-clusters", (e) => {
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
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (!id) return;
      const cam = camerasRef.current.find((c) => c.id === id);
      if (cam) onSelectCameraRef.current?.(cam);
    });

    map.on("mouseenter", "tp-camera-clusters", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "tp-camera-clusters", () => {
      map.getCanvas().style.cursor = "";
    });
    map.on("mouseenter", "tp-camera-point", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "tp-camera-point", () => {
      map.getCanvas().style.cursor = "";
    });

    return () => {
      if (timer) clearTimeout(timer);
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
      const opacity = pingOpacity(ping.createdAt) * (demo ? 0.85 : 1);
      if (opacity <= 0) continue;
      const el = pingMarkerEl(ping, opacity);
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onSelectPing?.(ping);
      });
      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([ping.lng, ping.lat])
        .addTo(map);
      pingMarkers.current.push(marker);
    }
  }, [pings, demo, onSelectPing]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!userPos || demo) {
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
  }, [userPos, demo, heading]);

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
    if (!map || !followUser || !userPos || demo) return;
    map.easeTo({
      center: [userPos.lng, userPos.lat],
      bearing: headingUp && heading != null ? heading : map.getBearing(),
      duration: 450,
    });
  }, [followUser, headingUp, userPos, heading, demo]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!headingUp) {
      map.easeTo({ bearing: 0, duration: 400 });
    }
  }, [headingUp]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className={`h-full w-full ${demo ? "tp-demo-map" : ""}`} />
      {demo && (
        <div
          className="pointer-events-none absolute inset-0 z-[2] tp-demo-blur"
          aria-hidden
        />
      )}
    </div>
  );
}
