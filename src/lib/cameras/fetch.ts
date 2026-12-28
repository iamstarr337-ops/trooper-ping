export const CAMERA_FETCH_TIMEOUT_MS = 10_000;
export const CAMERA_USER_AGENT =
  "TrooperPing/1.0 (traffic-camera aggregator; +https://trooperping.com)";

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = CAMERA_FETCH_TIMEOUT_MS
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("User-Agent")) {
    headers.set("User-Agent", CAMERA_USER_AGENT);
  }
  return fetch(url, {
    ...init,
    headers,
    cache: "no-store",
    signal: init.signal ?? AbortSignal.timeout(timeoutMs),
  });
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = CAMERA_FETCH_TIMEOUT_MS
): Promise<T> {
  const res = await fetchWithTimeout(url, init, timeoutMs);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return (await res.json()) as T;
}

export async function fetchText(
  url: string,
  init: RequestInit = {},
  timeoutMs = CAMERA_FETCH_TIMEOUT_MS
): Promise<string> {
  const res = await fetchWithTimeout(url, init, timeoutMs);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.text();
}

export function asFiniteNumber(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function cleanText(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).replace(/\s+/g, " ").trim();
  return s ? s : null;
}

export function encodeUrlSpaces(url: string): string {
  return url.replace(/ /g, "%20");
}

export function absolutizeUrl(url: string, host: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const base = host.replace(/\/$/, "");
  return url.startsWith("/") ? `${base}${url}` : `${base}/${url}`;
}

/** Parse WKT POINT(lng lat) used by IBI 511 feeds. */
export function parseWktPoint(
  wkt: string | null | undefined
): { lat: number; lng: number } | null {
  if (!wkt) return null;
  const m = wkt.match(
    /POINT\s*\(\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*\)/i
  );
  if (!m) return null;
  const lng = Number(m[1]);
  const lat = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

export async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  const n = Math.max(1, Math.min(concurrency, items.length || 1));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return out;
}
