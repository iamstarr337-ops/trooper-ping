/**
 * Server-only Mapbox access. The token never leaves this module's callers
 * on the server; do not import this file from client components.
 */

import { consumeMapboxQuota, mapboxQuotaAvailable } from "@/lib/mapboxQuota";

export const MAPBOX_DIRECTIONS_TIMEOUT_MS = 8000;
export const MAPBOX_GEOCODE_TIMEOUT_MS = 4000;

export function mapboxAccessToken(): string | null {
  const token = (process.env.MAPBOX_ACCESS_TOKEN || "").trim();
  return token ? token : null;
}

export function mapboxConfigured(): boolean {
  return mapboxAccessToken() != null;
}

/** Token present and this UTC month is still under the hard request cap. */
export async function mapboxReady(): Promise<boolean> {
  return mapboxConfigured() && (await mapboxQuotaAvailable());
}

export class MapboxRequestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "MapboxRequestError";
    this.status = status;
  }
}

/**
 * GET a Mapbox URL after reserving quota. Throws on cap, HTTP errors, or timeout.
 * The access token is appended here so route handlers never interpolate it.
 */
export async function fetchMapboxJson<T>(
  pathAndQuery: string,
  timeoutMs: number
): Promise<T> {
  const token = mapboxAccessToken();
  if (!token) {
    throw new MapboxRequestError(0, "mapbox_unconfigured");
  }
  if (!(await consumeMapboxQuota())) {
    throw new MapboxRequestError(0, "mapbox_cap");
  }

  const join = pathAndQuery.includes("?") ? "&" : "?";
  const url = `https://api.mapbox.com${pathAndQuery}${join}access_token=${encodeURIComponent(token)}`;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    throw new MapboxRequestError(0, timedOut ? "mapbox_timeout" : "mapbox_network");
  }

  if (!res.ok) {
    throw new MapboxRequestError(res.status, `mapbox_http_${res.status}`);
  }

  return (await res.json()) as T;
}
