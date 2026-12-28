export type MapStyleId = "day" | "night" | "satellite";

export const MAP_STYLE_STORAGE_KEY = "trooperping-map-style";
export const DEFAULT_MAP_STYLE: MapStyleId = "day";

export const OPENFREEMAP_LIBERTY =
  "https://tiles.openfreemap.org/styles/liberty";
export const OPENFREEMAP_DARK = "https://tiles.openfreemap.org/styles/dark";

const POI_LAYER_IDS = [
  "poi_r20",
  "poi_r7",
  "poi_r1",
  "poi_transit",
  "airport",
] as const;

export const SATELLITE_STYLE = {
  version: 8 as const,
  name: "TrooperPing Satellite",
  sources: {
    esri: {
      type: "raster" as const,
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      attribution:
        "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
      maxzoom: 19,
    },
  },
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  layers: [
    {
      id: "esri-satellite",
      type: "raster" as const,
      source: "esri",
    },
  ],
};

export function isMapStyleId(value: string | null): value is MapStyleId {
  return value === "day" || value === "night" || value === "satellite";
}

export function readStoredMapStyle(): MapStyleId {
  try {
    const raw = localStorage.getItem(MAP_STYLE_STORAGE_KEY);
    if (isMapStyleId(raw)) return raw;
  } catch {
    /* private mode */
  }
  return DEFAULT_MAP_STYLE;
}

export function storeMapStyle(style: MapStyleId) {
  try {
    localStorage.setItem(MAP_STYLE_STORAGE_KEY, style);
  } catch {
    /* ignore quota / private mode */
  }
}

type StyleLayer = {
  id: string;
  type: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
};

type StyleJson = {
  version: number;
  sources: Record<string, unknown>;
  sprite?: string;
  glyphs?: string;
  layers: StyleLayer[];
  [key: string]: unknown;
};

function withNightPoiPaint(layer: StyleLayer): StyleLayer {
  if (layer.type !== "symbol") return layer;
  return {
    ...layer,
    paint: {
      ...(layer.paint || {}),
      "text-color": "#e8eef8",
      "text-halo-color": "rgba(8, 12, 20, 0.92)",
      "text-halo-width": 1.4,
    },
  };
}

async function fetchStyle(url: string): Promise<StyleJson> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`style ${res.status}`);
  return (await res.json()) as StyleJson;
}

/** Night driving style: OpenFreeMap Dark plus Liberty POI / airport layers. */
export async function loadMapStyle(
  style: MapStyleId
): Promise<string | StyleJson | typeof SATELLITE_STYLE> {
  if (style === "day") return OPENFREEMAP_LIBERTY;
  if (style === "satellite") return SATELLITE_STYLE;

  const [dark, liberty] = await Promise.all([
    fetchStyle(OPENFREEMAP_DARK),
    fetchStyle(OPENFREEMAP_LIBERTY),
  ]);
  const existing = new Set(dark.layers.map((layer) => layer.id));
  const poiLayers = liberty.layers
    .filter((layer) =>
      (POI_LAYER_IDS as readonly string[]).includes(layer.id)
    )
    .filter((layer) => !existing.has(layer.id))
    .map(withNightPoiPaint);

  const insertAt = dark.layers.findIndex((layer) =>
    layer.id.startsWith("place_")
  );
  const layers = [...dark.layers];
  if (insertAt >= 0) layers.splice(insertAt, 0, ...poiLayers);
  else layers.push(...poiLayers);

  return { ...dark, layers };
}
