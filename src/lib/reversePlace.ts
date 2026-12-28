export interface ReverseAddress {
  road?: string;
  pedestrian?: string;
  footway?: string;
  cycleway?: string;
  path?: string;
  highway?: string;
  neighbourhood?: string;
  suburb?: string;
  quarter?: string;
  city_district?: string;
  hamlet?: string;
  village?: string;
  town?: string;
  city?: string;
  county?: string;
  state?: string;
}

const ROAD_KEYS = [
  "road",
  "pedestrian",
  "footway",
  "cycleway",
  "path",
  "highway",
] as const;

/** Short map label, e.g. "35.1495, -90.0490". */
export function formatCoordinateLabel(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

function clean(value?: string | null): string | null {
  if (!value) return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (/^(united states|usa|us)$/i.test(text)) return null;
  return text;
}

function pushUnique(parts: string[], value: string | null) {
  if (!value) return;
  if (parts.some((part) => part.toLowerCase() === value.toLowerCase())) return;
  parts.push(value);
}

/** Road + area, short enough to read at a glance. Null when nothing useful is known. */
export function shortReverseLabel(
  address: ReverseAddress | null | undefined,
  name?: string | null
): string | null {
  const source = address || {};
  let road: string | null = null;
  for (const key of ROAD_KEYS) {
    road = clean(source[key]);
    if (road) break;
  }
  const neighbourhood =
    clean(source.neighbourhood) ||
    clean(source.quarter) ||
    clean(source.suburb) ||
    clean(source.city_district);
  const locality =
    clean(source.city) ||
    clean(source.town) ||
    clean(source.village) ||
    clean(source.hamlet);
  const area =
    neighbourhood && neighbourhood.toLowerCase() !== road?.toLowerCase()
      ? neighbourhood
      : locality;
  const placeName = clean(name);

  const parts: string[] = [];
  if (road) {
    pushUnique(parts, road);
    pushUnique(parts, area);
  } else {
    if (placeName && placeName.toLowerCase() !== locality?.toLowerCase()) {
      pushUnique(parts, placeName);
    }
    pushUnique(parts, neighbourhood);
    pushUnique(parts, locality);
  }
  if (!parts.length) return null;

  const label = parts.slice(0, 2).join(", ");
  return label.length > 72 ? `${label.slice(0, 69)}…` : label;
}

export function labelFromDisplayName(displayName?: string | null): string | null {
  if (!displayName) return null;
  const parts = displayName
    .split(",")
    .map((part) => clean(part))
    .filter((part): part is string => Boolean(part))
    .filter((part) => !/^\d{5}(?:-\d{4})?$/.test(part));
  if (!parts.length) return null;
  const label = parts.slice(0, 2).join(", ");
  return label.length > 72 ? `${label.slice(0, 69)}…` : label;
}
