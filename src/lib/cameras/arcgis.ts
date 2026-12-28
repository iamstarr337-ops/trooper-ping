import { fetchJson } from "./fetch";

export interface ArcgisFeature {
  attributes?: Record<string, unknown>;
  geometry?: { x?: number; y?: number };
}

interface ArcgisQueryResponse {
  features?: ArcgisFeature[];
  exceededTransferLimit?: boolean;
  error?: { message?: string };
}

function withPaging(
  baseUrl: string,
  offset: number,
  pageSize: number
): string {
  const url = new URL(baseUrl);
  url.searchParams.set("resultOffset", String(offset));
  url.searchParams.set("resultRecordCount", String(pageSize));
  if (!url.searchParams.has("f")) url.searchParams.set("f", "json");
  if (!url.searchParams.has("outSR")) url.searchParams.set("outSR", "4326");
  if (!url.searchParams.has("outFields")) url.searchParams.set("outFields", "*");
  return url.toString();
}

/** Page through an ArcGIS FeatureServer/MapServer query until exhausted. */
export async function fetchArcgisFeatures(
  queryUrl: string,
  pageSize = 1000
): Promise<ArcgisFeature[]> {
  const out: ArcgisFeature[] = [];
  let offset = 0;
  for (let page = 0; page < 30; page++) {
    const data = await fetchJson<ArcgisQueryResponse>(
      withPaging(queryUrl, offset, pageSize)
    );
    if (data.error) {
      throw new Error(data.error.message || "ArcGIS query error");
    }
    const batch = Array.isArray(data.features) ? data.features : [];
    out.push(...batch);
    if (batch.length === 0) break;
    if (!data.exceededTransferLimit && batch.length < pageSize) break;
    offset += batch.length;
  }
  return out;
}

export function attrString(
  attrs: Record<string, unknown> | undefined,
  ...keys: string[]
): string | null {
  if (!attrs) return null;
  for (const key of keys) {
    const v = attrs[key];
    if (v == null) continue;
    const s = String(v).trim();
    if (s && s.toLowerCase() !== "not reported") return s;
  }
  return null;
}

export function featureLatLng(
  feature: ArcgisFeature
): { lat: number; lng: number } | null {
  const lat = Number(feature.geometry?.y);
  const lng = Number(feature.geometry?.x);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}
