import type {
  ExpressionSpecification,
  Map as MapLibreMap,
  PointLike,
} from "maplibre-gl";
import type { MapStyleId } from "@/lib/mapStyles";

export const VIEW_3D_STORAGE_KEY = "trooperping-view-3d";
export const MAPILLARY_COVERAGE_STORAGE_KEY = "trooperping-mapillary-coverage";

export const TERRAIN_SOURCE_ID = "tp-terrain-dem";
export const HILLSHADE_LAYER_ID = "tp-hillshade";
export const BUILDINGS_LAYER_ID = "tp-buildings-3d";
export const MAPILLARY_SOURCE_ID = "tp-mapillary";
export const MAPILLARY_SEQUENCE_LAYER_ID = "tp-mapillary-sequence";
export const MAPILLARY_IMAGE_LAYER_ID = "tp-mapillary-images";

export const TERRAIN_TILES =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const TERRAIN_ATTRIBUTION =
  '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a> · Mapzen / AWS Open Data';
export const MAPILLARY_TILES =
  "https://tiles.mapillary.com/maps/vtp/mly1_public/2/{z}/{x}/{y}";
export const MAPILLARY_ATTRIBUTION = "© Mapillary";

export const VIEW_3D_PITCH = 60;
export const MAP_MAX_PITCH = 70;
export const TERRAIN_EXAGGERATION = 1.2;
export const BUILDINGS_MIN_ZOOM = 15;

const ROAD_HIT_PX = 14;
const STOCK_BUILDING_3D = "building-3d";
const STOCK_BUILDING_FILL = "building";

export interface MapSceneOptions {
  view3d: boolean;
  terrain: boolean;
  mapStyle: MapStyleId;
  mapillaryToken: string | null;
  mapillaryCoverage: boolean;
}

export function readStoredView3d(): boolean {
  try {
    return localStorage.getItem(VIEW_3D_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function storeView3d(enabled: boolean) {
  try {
    localStorage.setItem(VIEW_3D_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    /* private mode */
  }
}

export function readStoredMapillaryCoverage(): boolean {
  try {
    return localStorage.getItem(MAPILLARY_COVERAGE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function storeMapillaryCoverage(enabled: boolean) {
  try {
    localStorage.setItem(MAPILLARY_COVERAGE_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    /* ignore quota / private mode */
  }
}

function styleLayers(map: MapLibreMap) {
  return map.getStyle()?.layers || [];
}

function firstLayerId(
  map: MapLibreMap,
  predicate: (layer: { id: string; type: string; "source-layer"?: string }) => boolean
): string | undefined {
  return styleLayers(map).find(predicate)?.id;
}

function vectorSourceId(map: MapLibreMap): string | null {
  const sources = map.getStyle()?.sources || {};
  if (sources.openmaptiles) return "openmaptiles";
  for (const [id, source] of Object.entries(sources)) {
    if (source && typeof source === "object" && "type" in source && source.type === "vector") {
      return id;
    }
  }
  return null;
}

function hideStockBuilding3d(map: MapLibreMap) {
  if (!map.getLayer(STOCK_BUILDING_3D)) return;
  try {
    map.setLayoutProperty(STOCK_BUILDING_3D, "visibility", "none");
  } catch {
    /* style may omit the layer */
  }
}

function buildingHeight(): ExpressionSpecification {
  return [
    "coalesce",
    ["get", "render_height"],
    ["get", "height"],
    10,
  ];
}

function buildingBase(): ExpressionSpecification {
  return [
    "coalesce",
    ["get", "render_min_height"],
    ["get", "min_height"],
    0,
  ];
}

function buildingColor(mapStyle: MapStyleId): string {
  return mapStyle === "night" ? "#6d7380" : "#d2cdc4";
}

function ensureTerrainSource(map: MapLibreMap) {
  if (map.getSource(TERRAIN_SOURCE_ID)) return;
  map.addSource(TERRAIN_SOURCE_ID, {
    type: "raster-dem",
    tiles: [TERRAIN_TILES],
    tileSize: 256,
    encoding: "terrarium",
    maxzoom: 15,
    attribution: TERRAIN_ATTRIBUTION,
  });
}

function ensureHillshade(map: MapLibreMap, mapStyle: MapStyleId, visible: boolean) {
  if (!map.getLayer(HILLSHADE_LAYER_ID)) {
    const before =
      firstLayerId(
        map,
        (layer) =>
          layer.id === STOCK_BUILDING_FILL ||
          layer.id.startsWith("road_") ||
          layer.id.startsWith("tunnel_")
      ) || firstLayerId(map, (layer) => layer.type === "symbol");
    map.addLayer(
      {
        id: HILLSHADE_LAYER_ID,
        type: "hillshade",
        source: TERRAIN_SOURCE_ID,
        paint: {
          "hillshade-exaggeration": mapStyle === "night" ? 0.22 : 0.3,
          "hillshade-shadow-color":
            mapStyle === "night" ? "#0b1220" : "#4b5563",
          "hillshade-highlight-color":
            mapStyle === "night" ? "#94a3b8" : "#f8f4ec",
          "hillshade-accent-color":
            mapStyle === "night" ? "#334155" : "#9ca3af",
          "hillshade-illumination-anchor": "viewport",
        },
      },
      before
    );
  } else {
    map.setPaintProperty(
      HILLSHADE_LAYER_ID,
      "hillshade-exaggeration",
      mapStyle === "night" ? 0.22 : 0.3
    );
  }
  map.setLayoutProperty(
    HILLSHADE_LAYER_ID,
    "visibility",
    visible ? "visible" : "none"
  );
}

function ensureBuildings(map: MapLibreMap, mapStyle: MapStyleId) {
  hideStockBuilding3d(map);
  const source = vectorSourceId(map);
  if (!source) return;
  if (!map.getLayer(STOCK_BUILDING_FILL) && mapStyle === "satellite") return;

  if (!map.getLayer(BUILDINGS_LAYER_ID)) {
    const before = firstLayerId(map, (layer) => layer.type === "symbol");
    try {
      map.addLayer(
        {
          id: BUILDINGS_LAYER_ID,
          type: "fill-extrusion",
          source,
          "source-layer": "building",
          minzoom: BUILDINGS_MIN_ZOOM,
          filter: ["!", ["has", "hide_3d"]],
          paint: {
            "fill-extrusion-color": buildingColor(mapStyle),
            "fill-extrusion-height": buildingHeight(),
            "fill-extrusion-base": buildingBase(),
            "fill-extrusion-opacity": 0.82,
            "fill-extrusion-vertical-gradient": true,
          },
        },
        before
      );
    } catch {
      /* source-layer missing on this style */
    }
  } else {
    map.setPaintProperty(
      BUILDINGS_LAYER_ID,
      "fill-extrusion-color",
      buildingColor(mapStyle)
    );
  }

  if (map.getLayer(STOCK_BUILDING_FILL) && map.getLayer(BUILDINGS_LAYER_ID)) {
    try {
      const fill = map.getLayer(STOCK_BUILDING_FILL);
      const minzoom = fill && "minzoom" in fill && typeof fill.minzoom === "number"
        ? fill.minzoom
        : 12;
      map.setLayerZoomRange(STOCK_BUILDING_FILL, minzoom, BUILDINGS_MIN_ZOOM);
    } catch {
      /* ignore */
    }
  }
}

function mapillaryTileUrl(token: string): string {
  return `${MAPILLARY_TILES}?access_token=${encodeURIComponent(token)}`;
}

function ensureMapillaryCoverage(
  map: MapLibreMap,
  token: string | null,
  enabled: boolean
) {
  const show = Boolean(token) && enabled;
  if (!token) {
    if (map.getLayer(MAPILLARY_IMAGE_LAYER_ID)) map.removeLayer(MAPILLARY_IMAGE_LAYER_ID);
    if (map.getLayer(MAPILLARY_SEQUENCE_LAYER_ID)) {
      map.removeLayer(MAPILLARY_SEQUENCE_LAYER_ID);
    }
    if (map.getSource(MAPILLARY_SOURCE_ID)) map.removeSource(MAPILLARY_SOURCE_ID);
    return;
  }

  if (!map.getSource(MAPILLARY_SOURCE_ID)) {
    map.addSource(MAPILLARY_SOURCE_ID, {
      type: "vector",
      tiles: [mapillaryTileUrl(token)],
      minzoom: 0,
      maxzoom: 14,
      attribution: MAPILLARY_ATTRIBUTION,
    });
  }

  const before = firstLayerId(map, (layer) => layer.type === "symbol");
  if (!map.getLayer(MAPILLARY_SEQUENCE_LAYER_ID)) {
    map.addLayer(
      {
        id: MAPILLARY_SEQUENCE_LAYER_ID,
        type: "line",
        source: MAPILLARY_SOURCE_ID,
        "source-layer": "sequence",
        minzoom: 6,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#00d1c1",
          "line-width": 2,
          "line-opacity": 0.72,
        },
      },
      before
    );
  }
  if (!map.getLayer(MAPILLARY_IMAGE_LAYER_ID)) {
    map.addLayer(
      {
        id: MAPILLARY_IMAGE_LAYER_ID,
        type: "circle",
        source: MAPILLARY_SOURCE_ID,
        "source-layer": "image",
        minzoom: 14,
        paint: {
          "circle-color": "#ff2bd6",
          "circle-radius": 3.2,
          "circle-opacity": 0.8,
          "circle-stroke-width": 1,
          "circle-stroke-color": "#ffffff",
        },
      },
      before
    );
  }

  const visibility = show ? "visible" : "none";
  map.setLayoutProperty(MAPILLARY_SEQUENCE_LAYER_ID, "visibility", visibility);
  map.setLayoutProperty(MAPILLARY_IMAGE_LAYER_ID, "visibility", visibility);
}

function applyTerrain(map: MapLibreMap, enabled: boolean) {
  try {
    if (enabled) {
      map.setTerrain({
        source: TERRAIN_SOURCE_ID,
        exaggeration: TERRAIN_EXAGGERATION,
      });
    } else {
      map.setTerrain(null);
    }
  } catch {
    /* terrain is unavailable until the DEM source is ready */
  }
}

/** Add or refresh 3D buildings, terrain, hillshade, and Mapillary coverage. */
export function syncMapScene(map: MapLibreMap, options: MapSceneOptions) {
  if (!map.isStyleLoaded()) return;

  hideStockBuilding3d(map);
  if (options.mapStyle !== "satellite") {
    ensureBuildings(map, options.mapStyle);
  }

  const wantDem = options.view3d;
  if (wantDem) {
    ensureTerrainSource(map);
    ensureHillshade(map, options.mapStyle, options.terrain);
    applyTerrain(map, options.terrain);
  } else {
    if (map.getLayer(HILLSHADE_LAYER_ID)) {
      map.setLayoutProperty(HILLSHADE_LAYER_ID, "visibility", "none");
    }
    applyTerrain(map, false);
  }

  ensureMapillaryCoverage(
    map,
    options.mapillaryToken,
    options.mapillaryCoverage
  );
}

function roadLayerIds(map: MapLibreMap): string[] {
  return styleLayers(map)
    .filter((layer) => {
      if (layer.type !== "line") return false;
      const sourceLayer =
        "source-layer" in layer ? String(layer["source-layer"] || "") : "";
      if (sourceLayer !== "transportation") return false;
      const id = layer.id.toLowerCase();
      if (id.includes("rail") || id.includes("hatching")) return false;
      return Boolean(map.getLayer(layer.id));
    })
    .map((layer) => layer.id);
}

export function queryRoadAtPoint(
  map: MapLibreMap,
  point: { x: number; y: number }
): boolean {
  const layers = roadLayerIds(map);
  if (layers.length === 0) return false;
  const box: [PointLike, PointLike] = [
    [point.x - ROAD_HIT_PX, point.y - ROAD_HIT_PX],
    [point.x + ROAD_HIT_PX, point.y + ROAD_HIT_PX],
  ];
  try {
    return map.queryRenderedFeatures(box, { layers }).length > 0;
  } catch {
    return false;
  }
}
