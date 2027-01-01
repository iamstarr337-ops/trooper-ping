import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  ExpressionSpecification,
  FilterSpecification,
  Map as MapLibreMap,
  MapGeoJSONFeature,
  PointLike,
} from "maplibre-gl";
import {
  BedDouble,
  Building2,
  Bus,
  Coffee,
  Fuel,
  GraduationCap,
  Hospital,
  Landmark,
  MapPin,
  Plane,
  ShoppingBag,
  TrainFront,
  Trees,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import type { PlaceResult } from "@/lib/places";
import { labelForCategory } from "@/lib/places";

export const POI_SYMBOL_LAYERS = [
  "poi_r1",
  "poi_r7",
  "poi_r20",
  "poi_transit",
  "airport",
] as const;

export const POI_HIT_PX = 12;

const POI_NAME_KEYS = [
  "name",
  "name:en",
  "name_en",
  "name:latin",
  "name_int",
  "brand",
  "operator",
] as const;

export const POI_TEXT_FIELD = [
  "coalesce",
  ["get", "name:en"],
  ["get", "name_en"],
  ["get", "name"],
  ["get", "name:latin"],
  ["get", "name_int"],
  ["get", "brand"],
  ["get", "operator"],
  "",
];

export type PoiCategoryId =
  | "food"
  | "coffee"
  | "shopping"
  | "auto"
  | "lodging"
  | "health"
  | "education"
  | "parks"
  | "airport"
  | "transit"
  | "civic"
  | "place";

export interface PoiCategory {
  id: PoiCategoryId;
  color: string;
  label: string;
  icon: LucideIcon;
  imageId: string;
  size: number;
}

const CATEGORIES: Record<PoiCategoryId, PoiCategory> = {
  food: {
    id: "food",
    color: "#f97316",
    label: "Restaurant",
    icon: Utensils,
    imageId: "tp-poi-food",
    size: 22,
  },
  coffee: {
    id: "coffee",
    color: "#92400e",
    label: "Cafe",
    icon: Coffee,
    imageId: "tp-poi-coffee",
    size: 22,
  },
  shopping: {
    id: "shopping",
    color: "#c026d3",
    label: "Shop",
    icon: ShoppingBag,
    imageId: "tp-poi-shopping",
    size: 22,
  },
  auto: {
    id: "auto",
    color: "#2563eb",
    label: "Gas / auto",
    icon: Fuel,
    imageId: "tp-poi-auto",
    size: 22,
  },
  lodging: {
    id: "lodging",
    color: "#4f46e5",
    label: "Lodging",
    icon: BedDouble,
    imageId: "tp-poi-lodging",
    size: 22,
  },
  health: {
    id: "health",
    color: "#dc2626",
    label: "Health",
    icon: Hospital,
    imageId: "tp-poi-health",
    size: 22,
  },
  education: {
    id: "education",
    color: "#d97706",
    label: "Education",
    icon: GraduationCap,
    imageId: "tp-poi-education",
    size: 22,
  },
  parks: {
    id: "parks",
    color: "#16a34a",
    label: "Park",
    icon: Trees,
    imageId: "tp-poi-parks",
    size: 22,
  },
  airport: {
    id: "airport",
    color: "#0ea5e9",
    label: "Airport",
    icon: Plane,
    imageId: "tp-poi-airport",
    size: 28,
  },
  transit: {
    id: "transit",
    color: "#0ea5e9",
    label: "Transit",
    icon: TrainFront,
    imageId: "tp-poi-transit",
    size: 22,
  },
  civic: {
    id: "civic",
    color: "#64748b",
    label: "Public",
    icon: Landmark,
    imageId: "tp-poi-civic",
    size: 22,
  },
  place: {
    id: "place",
    color: "#475569",
    label: "Place",
    icon: MapPin,
    imageId: "tp-poi-place",
    size: 22,
  },
};

const BUS_CATEGORY: PoiCategory = {
  ...CATEGORIES.transit,
  icon: Bus,
  imageId: "tp-poi-bus",
  label: "Bus",
};

const BUILDING_CATEGORY: PoiCategory = {
  ...CATEGORIES.civic,
  icon: Building2,
  imageId: "tp-poi-building",
  label: "Building",
};

const CLASS_TO_CATEGORY: Record<string, PoiCategoryId> = {
  restaurant: "food",
  fast_food: "food",
  bakery: "food",
  ice_cream: "food",
  butcher: "food",
  sushi: "food",
  beer: "food",
  bar: "food",
  cafe: "coffee",
  shop: "shopping",
  grocery: "shopping",
  clothing_store: "shopping",
  alcohol_shop: "shopping",
  florist: "shopping",
  furniture: "shopping",
  laundry: "shopping",
  hairdresser: "shopping",
  gift: "shopping",
  fuel: "auto",
  car: "auto",
  bicycle: "auto",
  bicycle_rental: "auto",
  lodging: "lodging",
  hospital: "health",
  pharmacy: "health",
  doctors: "health",
  dentist: "health",
  veterinary: "health",
  school: "education",
  college: "education",
  library: "education",
  park: "parks",
  garden: "parks",
  playground: "parks",
  dog_park: "parks",
  picnic_site: "parks",
  pitch: "parks",
  stadium: "parks",
  golf: "parks",
  swimming: "parks",
  zoo: "parks",
  campsite: "parks",
  mountain: "parks",
  attraction: "parks",
  amusement_park: "parks",
  aquarium: "parks",
  airport: "airport",
  airfield: "airport",
  heliport: "airport",
  bus: "transit",
  railway: "transit",
  railway_metro: "transit",
  ferry: "transit",
  harbor: "transit",
  aerialway: "transit",
  town_hall: "civic",
  police: "civic",
  fire_station: "civic",
  post: "civic",
  embassy: "civic",
  prison: "civic",
  place_of_worship: "civic",
  cemetery: "civic",
  ranger_station: "civic",
  bank: "shopping",
  parking: "auto",
  parking_garage: "auto",
  cinema: "shopping",
  theatre: "civic",
  museum: "civic",
  art_gallery: "civic",
  music: "civic",
  castle: "parks",
  monument: "civic",
  lighthouse: "parks",
  toilets: "civic",
  drinking_water: "civic",
  information: "civic",
  commercial: "shopping",
  building: "civic",
  office: "shopping",
  charging_station: "auto",
  shelter: "civic",
  recycling: "civic",
  bicycle_parking: "auto",
  swimming_pool: "parks",
  nightclub: "food",
  convenience: "shopping",
  hotel: "lodging",
  motel: "lodging",
  artwork: "civic",
  government: "civic",
  clothes: "shopping",
  beauty: "shopping",
};

const LABEL_TO_CATEGORY: Record<string, PoiCategoryId> = {
  restaurant: "food",
  cafe: "coffee",
  "gas station": "auto",
  hotel: "lodging",
  hospital: "health",
  clinic: "health",
  pharmacy: "health",
  park: "parks",
  airport: "airport",
  transit: "transit",
  landmark: "civic",
  business: "shopping",
  building: "civic",
  place: "place",
};

export function poiCategory(
  poiClass?: string | null,
  subclass?: string | null
): PoiCategory {
  const keys = [subclass, poiClass]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  for (const key of keys) {
    if (key === "bus") return BUS_CATEGORY;
    if (key === "building" || key === "commercial") return BUILDING_CATEGORY;
    const id = CLASS_TO_CATEGORY[key];
    if (id) return CATEGORIES[id];
  }
  return CATEGORIES.place;
}

export function poiCategoryForPlace(place: PlaceResult): PoiCategory {
  if (place.poiClass || place.poiSubclass) {
    return poiCategory(place.poiClass, place.poiSubclass);
  }
  const label = (place.category || "").toLowerCase();
  const id = LABEL_TO_CATEGORY[label];
  if (id === "transit" && label.includes("bus")) return BUS_CATEGORY;
  if (id) return CATEGORIES[id];
  return poiCategory(place.category, place.subtitle);
}

export function poiIconImageExpression(): unknown[] {
  const entries: unknown[] = ["match", ["coalesce", ["get", "subclass"], ["get", "class"], ""]];
  const seen = new Set<string>();
  for (const key of Object.keys(CLASS_TO_CATEGORY)) {
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(key, poiCategory(key, key).imageId);
  }
  entries.push([
    "match",
    ["get", "class"],
    "bus",
    BUS_CATEGORY.imageId,
    "airport",
    CATEGORIES.airport.imageId,
    "lodging",
    CATEGORIES.lodging.imageId,
    CATEGORIES.place.imageId,
  ]);
  return entries;
}

type CachedImage = {
  data: ImageData;
  pixelRatio: number;
};

let imageCache: Map<string, CachedImage> | null = null;
let imageCachePromise: Promise<Map<string, CachedImage>> | null = null;

function pixelRatio(): number {
  if (typeof window === "undefined") return 1;
  return Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);
}

function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("poi icon svg"));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

async function renderCategoryImage(category: PoiCategory): Promise<CachedImage> {
  const ratio = pixelRatio();
  const size = category.size;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(size * ratio);
  canvas.height = Math.round(size * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("poi icon canvas");
  }
  ctx.scale(ratio, ratio);
  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2 - 0.75;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = category.color;
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.stroke();

  const glyph = Math.round(size * 0.58);
  const svg = renderToStaticMarkup(
    createElement(category.icon, {
      size: glyph,
      strokeWidth: 2.2,
      color: "#ffffff",
      absoluteStrokeWidth: true,
    })
  );
  const img = await loadSvgImage(svg);
  const offset = (size - glyph) / 2;
  ctx.drawImage(img, offset, offset, glyph, glyph);
  return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: ratio };
}

function categoriesToRender(): PoiCategory[] {
  return [
    ...Object.values(CATEGORIES),
    BUS_CATEGORY,
    BUILDING_CATEGORY,
  ];
}

export function loadPoiIconImages(): Promise<Map<string, CachedImage>> {
  if (imageCache) return Promise.resolve(imageCache);
  if (!imageCachePromise) {
    imageCachePromise = Promise.all(
      categoriesToRender().map(async (category) => {
        const image = await renderCategoryImage(category);
        return [category.imageId, image] as const;
      })
    ).then((entries) => {
      imageCache = new Map(entries);
      return imageCache;
    });
  }
  return imageCachePromise;
}

export function addPoiIconImage(map: MapLibreMap, id: string): boolean {
  const cached = imageCache?.get(id);
  if (!cached) return false;
  if (map.hasImage(id)) return true;
  map.addImage(id, cached.data, { pixelRatio: cached.pixelRatio, sdf: false });
  return true;
}

export async function ensurePoiIcons(map: MapLibreMap): Promise<void> {
  const images = await loadPoiIconImages();
  images.forEach((image, id) => {
    if (!map.hasImage(id)) {
      map.addImage(id, image.data, { pixelRatio: image.pixelRatio, sdf: false });
    }
  });
}

const POI_POINT_FILTER = [
  "match",
  ["geometry-type"],
  ["MultiPoint", "Point"],
  true,
  false,
] as unknown as FilterSpecification;

const POI_RANK = ["coalesce", ["get", "rank"], 99] as unknown as ExpressionSpecification;

function applyPoiSymbolLayout(
  map: MapLibreMap,
  id: string,
  iconImage: unknown
) {
  map.setLayoutProperty(id, "icon-image", iconImage);
  map.setLayoutProperty(id, "icon-size", 1);
  map.setLayoutProperty(id, "icon-allow-overlap", false);
  map.setLayoutProperty(id, "icon-optional", false);
  map.setLayoutProperty(id, "icon-padding", 2);
  map.setLayoutProperty(id, "text-field", POI_TEXT_FIELD);
  map.setLayoutProperty(id, "text-optional", true);
  map.setLayoutProperty(id, "text-padding", 2);
  map.setLayoutProperty(id, "symbol-sort-key", POI_RANK);
}

export function applyPoiIconStyle(map: MapLibreMap): void {
  const expression = poiIconImageExpression();
  if (map.getLayer("poi_r1")) {
    try {
      applyPoiSymbolLayout(map, "poi_r1", expression);
      map.setFilter("poi_r1", [
        "all",
        POI_POINT_FILTER,
        ["<", POI_RANK, 7],
      ] as unknown as FilterSpecification);
      map.setLayerZoomRange("poi_r1", 13, 24);
    } catch {
      /* style may omit the layer */
    }
  }
  if (map.getLayer("poi_r7")) {
    try {
      applyPoiSymbolLayout(map, "poi_r7", expression);
      map.setFilter("poi_r7", [
        "all",
        POI_POINT_FILTER,
        [">=", POI_RANK, 7],
        ["<", POI_RANK, 20],
      ] as unknown as FilterSpecification);
      map.setLayerZoomRange("poi_r7", 15, 24);
    } catch {
      /* ignore */
    }
  }
  if (map.getLayer("poi_r20")) {
    try {
      applyPoiSymbolLayout(map, "poi_r20", expression);
      map.setFilter("poi_r20", [
        "all",
        POI_POINT_FILTER,
        [">=", POI_RANK, 20],
      ] as unknown as FilterSpecification);
      map.setLayerZoomRange("poi_r20", 16, 24);
    } catch {
      /* ignore */
    }
  }
  if (map.getLayer("poi_transit")) {
    try {
      applyPoiSymbolLayout(map, "poi_transit", [
        "match",
        ["get", "class"],
        "airport",
        CATEGORIES.airport.imageId,
        "bus",
        BUS_CATEGORY.imageId,
        CATEGORIES.transit.imageId,
      ]);
      map.setLayerZoomRange("poi_transit", 12, 24);
    } catch {
      /* ignore */
    }
  }
  if (map.getLayer("airport")) {
    try {
      applyPoiSymbolLayout(map, "airport", CATEGORIES.airport.imageId);
    } catch {
      /* ignore */
    }
  }
}

export async function installPoiIcons(map: MapLibreMap): Promise<void> {
  await ensurePoiIcons(map);
  applyPoiIconStyle(map);
}

function existingPoiLayers(map: MapLibreMap): string[] {
  return POI_SYMBOL_LAYERS.filter((id) => Boolean(map.getLayer(id)));
}

function propText(
  props: Record<string, unknown> | null | undefined,
  key: string
): string | null {
  if (!props) return null;
  const value = props[key];
  if (typeof value === "string") {
    const text = value.trim();
    return text ? text : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

export function poiFeatureName(
  feature: MapGeoJSONFeature | { properties?: Record<string, unknown> | null }
): string | null {
  const props = (feature.properties || {}) as Record<string, unknown>;
  for (const key of POI_NAME_KEYS) {
    const text = propText(props, key);
    if (text) return text;
  }
  return null;
}

function layerStackIndex(map: MapLibreMap, layerId: string | undefined): number {
  if (!layerId) return -1;
  const layers = map.getStyle()?.layers || [];
  return layers.findIndex((layer) => layer.id === layerId);
}

export function queryPoiAtPoint(
  map: MapLibreMap,
  point: { x: number; y: number }
): MapGeoJSONFeature | null {
  const layers = existingPoiLayers(map);
  if (layers.length === 0) return null;
  const box: [PointLike, PointLike] = [
    [point.x - POI_HIT_PX, point.y - POI_HIT_PX],
    [point.x + POI_HIT_PX, point.y + POI_HIT_PX],
  ];
  const hits = map
    .queryRenderedFeatures(box, { layers })
    .filter((feature) =>
      POI_SYMBOL_LAYERS.includes(
        (feature.layer?.id || "") as (typeof POI_SYMBOL_LAYERS)[number]
      )
    )
    .sort(
      (a: MapGeoJSONFeature, b: MapGeoJSONFeature) =>
        layerStackIndex(map, b.layer?.id) - layerStackIndex(map, a.layer?.id)
    );
  return hits.find((feature) => poiFeatureName(feature)) ?? hits[0] ?? null;
}

function featureLngLat(
  feature: MapGeoJSONFeature
): { lat: number; lng: number } | null {
  if (feature.geometry.type !== "Point") return null;
  const [lng, lat] = feature.geometry.coordinates;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

export function placeFromPoiFeature(
  feature: MapGeoJSONFeature
): PlaceResult | null {
  const coords = featureLngLat(feature);
  if (!coords) return null;
  const props = feature.properties || {};
  const poiClass =
    (typeof props.class === "string" && props.class) ||
    (feature.layer?.id === "airport" ? "airport" : null);
  const poiSubclass =
    typeof props.subclass === "string" ? props.subclass : null;
  const category = poiCategory(poiClass, poiSubclass);
  const resolved = poiFeatureName(feature);
  const name = resolved || category.label;
  const address =
    propText(props as Record<string, unknown>, "addr:street") ||
    propText(props as Record<string, unknown>, "address") ||
    "";
  const iata = propText(props as Record<string, unknown>, "iata");
  return {
    id: `poi-${poiClass || "place"}-${coords.lng.toFixed(5)}-${coords.lat.toFixed(5)}`,
    name,
    subtitle: address || iata || "",
    category: labelForCategory(poiSubclass, poiClass) || category.label,
    lat: coords.lat,
    lng: coords.lng,
    distanceKm: null,
    poiClass,
    poiSubclass,
    nameFromTile: Boolean(resolved),
  };
}

export function placeNeedsNameLookup(place: PlaceResult): boolean {
  if (place.nameFromTile) return false;
  const name = (place.name || "").trim();
  if (!name) return true;
  const category = (place.category || "").trim().toLowerCase();
  return name.toLowerCase() === category;
}

export function formatStraightLineMiles(km: number): string {
  return `${(km * 0.621371).toFixed(1)} mi`;
}
