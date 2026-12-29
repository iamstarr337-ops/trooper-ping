/**
 * Server-only Mapillary access. The token never belongs in NEXT_PUBLIC_*.
 * Coverage tiles still need the client token in the browser; /api/map-config
 * exposes it only when MAPILLARY_ACCESS_TOKEN is set.
 */

import { distanceKm } from "@/lib/geo";
import {
  mapillaryImagePageUrl,
  type StreetViewImage,
} from "@/lib/streetview";

const GRAPH_IMAGES = "https://graph.mapillary.com/images";
const SEARCH_DELTA_DEG = 0.0008;
const MAX_IMAGES = 10;
const FETCH_TIMEOUT_MS = 8000;

interface MapillaryGeometry {
  type?: string;
  coordinates?: unknown;
}

interface MapillaryImageRow {
  id?: unknown;
  thumb_1024_url?: unknown;
  computed_geometry?: MapillaryGeometry | null;
  captured_at?: unknown;
  compass_angle?: unknown;
}

export function mapillaryAccessToken(): string | null {
  const token = (process.env.MAPILLARY_ACCESS_TOKEN || "").trim();
  return token ? token : null;
}

export function mapillaryConfigured(): boolean {
  return mapillaryAccessToken() != null;
}

function bboxAround(lat: number, lng: number): string {
  const latDelta = SEARCH_DELTA_DEG;
  const cos = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const lngDelta = SEARCH_DELTA_DEG / cos;
  const west = lng - lngDelta;
  const south = lat - latDelta;
  const east = lng + lngDelta;
  const north = lat + latDelta;
  return `${west},${south},${east},${north}`;
}

function pointFromGeometry(
  geometry: MapillaryGeometry | null | undefined
): { lat: number; lng: number } | null {
  if (!geometry || geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) {
    return null;
  }
  const lng = Number(geometry.coordinates[0]);
  const lat = Number(geometry.coordinates[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function asImage(
  row: MapillaryImageRow,
  fallback: { lat: number; lng: number }
): StreetViewImage | null {
  const id = row.id == null ? "" : String(row.id);
  const thumbUrl =
    typeof row.thumb_1024_url === "string" ? row.thumb_1024_url.trim() : "";
  if (!id || !thumbUrl) return null;
  const point = pointFromGeometry(row.computed_geometry) || fallback;
  const capturedAt =
    typeof row.captured_at === "number" && Number.isFinite(row.captured_at)
      ? row.captured_at
      : null;
  const compassAngle =
    typeof row.compass_angle === "number" && Number.isFinite(row.compass_angle)
      ? row.compass_angle
      : null;
  return {
    id,
    thumbUrl,
    lat: point.lat,
    lng: point.lng,
    capturedAt,
    compassAngle,
    pageUrl: mapillaryImagePageUrl(id),
  };
}

export async function lookupNearbyStreetImages(
  lat: number,
  lng: number
): Promise<StreetViewImage[]> {
  const token = mapillaryAccessToken();
  if (!token) return [];

  const params = new URLSearchParams({
    fields: "id,thumb_1024_url,computed_geometry,captured_at,compass_angle",
    bbox: bboxAround(lat, lng),
    limit: String(MAX_IMAGES),
  });
  const url = `${GRAPH_IMAGES}?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Authorization: `OAuth ${token}` },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return [];
    const body = (await res.json().catch(() => null)) as
      | { data?: MapillaryImageRow[] }
      | null;
    const rows = Array.isArray(body?.data) ? body.data : [];
    return rows
      .map((row) => asImage(row, { lat, lng }))
      .filter((image): image is StreetViewImage => image != null)
      .sort(
        (a, b) =>
          distanceKm(lat, lng, a.lat, a.lng) - distanceKm(lat, lng, b.lat, b.lng)
      )
      .slice(0, MAX_IMAGES);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
