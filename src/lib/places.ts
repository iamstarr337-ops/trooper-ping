import { distanceKm } from "@/lib/geo";

export const PLACES_USER_AGENT =
  "TrooperPing/1.0 (https://trooperping.com; support@trooperping.com)";

export const PLACES_ACCEPT_LANGUAGE = "en-US,en;q=0.9";

export interface PlaceResult {
  id: string;
  name: string;
  subtitle: string;
  category: string;
  lat: number;
  lng: number;
  distanceKm: number | null;
  poiClass?: string | null;
  poiSubclass?: string | null;
  /** True when the map tile already provided a business name. */
  nameFromTile?: boolean;
}

export function formatDistanceMiles(km: number | null | undefined): string {
  if (km == null || !Number.isFinite(km)) return "";
  const miles = km * 0.621371;
  if (miles < 0.1) return `${Math.max(1, Math.round(miles * 5280))} ft`;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export function placeDistanceKm(
  lat: number,
  lng: number,
  origin?: { lat: number; lng: number } | null
): number | null {
  if (!origin) return null;
  return distanceKm(origin.lat, origin.lng, lat, lng);
}

const CATEGORY_LABELS: Record<string, string> = {
  aeroway: "Airport",
  aerodrome: "Airport",
  airport: "Airport",
  amenity: "Place",
  fuel: "Gas station",
  restaurant: "Restaurant",
  fast_food: "Restaurant",
  cafe: "Cafe",
  hospital: "Hospital",
  clinic: "Clinic",
  pharmacy: "Pharmacy",
  parking: "Parking",
  toilets: "Restroom",
  shelter: "Rest stop",
  bus_station: "Transit",
  charging_station: "EV charging",
  highway: "Road",
  motorway: "Highway",
  rest_area: "Rest stop",
  services: "Rest stop",
  tourism: "Landmark",
  attraction: "Landmark",
  hotel: "Hotel",
  motel: "Hotel",
  park: "Park",
  leisure: "Park",
  shop: "Business",
  building: "Building",
  place: "Place",
  city: "City",
  town: "Town",
  village: "Town",
  hamlet: "Town",
  administrative: "Area",
  locality: "City",
  neighborhood: "Area",
  poi: "Place",
  pointaddress: "Address",
  streetaddress: "Address",
  streetname: "Road",
  postal: "Area",
  postalext: "Area",
};

export function labelForCategory(
  category?: string | null,
  type?: string | null
): string {
  const keys = [type, category].filter(Boolean) as string[];
  for (const key of keys) {
    const compact = key.toLowerCase().replace(/[\s_-]+/g, "");
    const label = CATEGORY_LABELS[key.toLowerCase()] || CATEGORY_LABELS[compact];
    if (label) return label;
  }
  if (type) return type.replace(/_/g, " ");
  if (category) return category.replace(/_/g, " ");
  return "Place";
}
