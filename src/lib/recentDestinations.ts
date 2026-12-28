import type { PlaceResult } from "@/lib/places";

const STORAGE_KEY = "tp-recent-destinations";
const MAX_RECENTS = 8;

export interface RecentDestination {
  id: string;
  name: string;
  subtitle: string;
  category: string;
  lat: number;
  lng: number;
}

function isRecent(value: unknown): value is RecentDestination {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<RecentDestination>;
  return (
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    typeof item.lat === "number" &&
    typeof item.lng === "number" &&
    Number.isFinite(item.lat) &&
    Number.isFinite(item.lng)
  );
}

export function readRecentDestinations(): RecentDestination[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecent).slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

function writeRecentDestinations(items: RecentDestination[]): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_RECENTS))
    );
  } catch {
    /* private mode */
  }
}

export function rememberRecentDestination(
  place: Pick<PlaceResult, "id" | "name" | "subtitle" | "category" | "lat" | "lng">
): RecentDestination[] {
  const next: RecentDestination = {
    id: place.id,
    name: place.name,
    subtitle: place.subtitle || "",
    category: place.category || "Place",
    lat: place.lat,
    lng: place.lng,
  };
  const rest = readRecentDestinations().filter((item) => {
    if (item.id === next.id) return false;
    return !(
      item.lat.toFixed(4) === next.lat.toFixed(4) &&
      item.lng.toFixed(4) === next.lng.toFixed(4)
    );
  });
  const items = [next, ...rest].slice(0, MAX_RECENTS);
  writeRecentDestinations(items);
  return items;
}

export function clearRecentDestinations(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* private mode */
  }
}

export function recentAsPlace(
  item: RecentDestination,
  distanceKm: number | null
): PlaceResult {
  return {
    id: item.id,
    name: item.name,
    subtitle: item.subtitle,
    category: item.category,
    lat: item.lat,
    lng: item.lng,
    distanceKm,
  };
}
