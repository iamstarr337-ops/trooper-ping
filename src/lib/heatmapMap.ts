import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { HeatCell } from "./heatmapShared";
import { LITE_HEATMAP_MAX_ZOOM, PRO_HEATMAP_MAX_ZOOM } from "./heatmapShared";

const SOURCE_ID = "tp-heatmap";
const LAYER_ID = "tp-heatmap-layer";

export function heatmapToGeoJson(cells: HeatCell[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: cells.map((cell) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [cell.lng, cell.lat] },
      properties: { weight: cell.weight },
    })),
  };
}

export function syncHeatmapLayer(
  map: MapLibreMap,
  options: {
    enabled: boolean;
    cells: HeatCell[];
    detail: "low" | "full";
  }
): void {
  const data = heatmapToGeoJson(options.enabled ? options.cells : []);
  const existing = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
  const low = options.detail === "low";
  const maxzoom = low ? LITE_HEATMAP_MAX_ZOOM : PRO_HEATMAP_MAX_ZOOM;

  if (existing) {
    existing.setData(data);
    if (map.getLayer(LAYER_ID)) {
      map.setLayerZoomRange(LAYER_ID, 0, maxzoom);
      map.setPaintProperty(LAYER_ID, "heatmap-radius", low ? 42 : 22);
      map.setPaintProperty(LAYER_ID, "heatmap-intensity", low ? 0.55 : 1);
      map.setPaintProperty(LAYER_ID, "heatmap-opacity", options.enabled ? (low ? 0.55 : 0.78) : 0);
    }
    return;
  }

  if (!map.isStyleLoaded()) return;

  map.addSource(SOURCE_ID, { type: "geojson", data });
  const before = map.getLayer("tp-camera-clusters")
    ? "tp-camera-clusters"
    : map.getLayer("tp-route-casing")
      ? "tp-route-casing"
      : undefined;

  map.addLayer(
    {
      id: LAYER_ID,
      type: "heatmap",
      source: SOURCE_ID,
      maxzoom,
      paint: {
        "heatmap-weight": [
          "interpolate",
          ["linear"],
          ["get", "weight"],
          0,
          0,
          6,
          1,
        ],
        "heatmap-intensity": low ? 0.55 : 1,
        "heatmap-radius": low ? 42 : 22,
        "heatmap-opacity": options.enabled ? (low ? 0.55 : 0.78) : 0,
        "heatmap-color": [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0,
          "rgba(0,0,0,0)",
          0.2,
          "rgba(56,189,248,0.35)",
          0.45,
          "rgba(251,191,36,0.55)",
          0.7,
          "rgba(249,115,22,0.7)",
          1,
          "rgba(239,68,68,0.85)",
        ],
      },
    },
    before
  );
}
