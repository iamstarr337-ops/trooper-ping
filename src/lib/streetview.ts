export interface StreetViewImage {
  id: string;
  thumbUrl: string;
  lat: number;
  lng: number;
  capturedAt: number | null;
  compassAngle: number | null;
  pageUrl: string;
}

export interface StreetViewResponse {
  available: boolean;
  images: StreetViewImage[];
}

export interface MapConfigResponse {
  mapillaryEnabled: boolean;
  mapillaryAccessToken: string | null;
}

export const MAPILLARY_IMAGE_ATTRIBUTION =
  "Images © Mapillary contributors, CC BY-SA";

export function mapillaryImagePageUrl(id: string): string {
  return `https://www.mapillary.com/app/?pKey=${encodeURIComponent(id)}&focus=photo`;
}

export async function fetchMapConfig(
  signal?: AbortSignal
): Promise<MapConfigResponse> {
  const res = await fetch("/api/map-config", { signal });
  const data = (await res.json().catch(() => ({}))) as Partial<MapConfigResponse>;
  const token =
    typeof data.mapillaryAccessToken === "string" && data.mapillaryAccessToken
      ? data.mapillaryAccessToken
      : null;
  return {
    mapillaryEnabled: Boolean(data.mapillaryEnabled && token),
    mapillaryAccessToken: token,
  };
}

export async function fetchStreetView(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<StreetViewResponse> {
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
  });
  const res = await fetch(`/api/streetview?${params.toString()}`, { signal });
  const data = (await res.json().catch(() => ({}))) as Partial<StreetViewResponse>;
  const images = Array.isArray(data.images) ? data.images : [];
  return {
    available: Boolean(data.available),
    images: images.filter(
      (image): image is StreetViewImage =>
        Boolean(image) &&
        typeof image.id === "string" &&
        typeof image.thumbUrl === "string"
    ),
  };
}
