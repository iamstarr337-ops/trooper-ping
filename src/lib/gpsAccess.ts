/** Permission memory and watch options for live GPS. */

export const GPS_GRANTED_KEY = "trooperping_gps_granted";
export const GPS_PROMPT_DISMISSED_KEY = "trooperping_gps_prompt_dismissed";

export const GPS_WATCH_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 1000,
  timeout: 15000,
};

/** Cached fixes older than this are not a live lock. */
export const GPS_STALE_MS = 20_000;

export type GpsPhase =
  | "checking"
  | "prompt"
  | "granted"
  | "denied"
  | "unsupported";

export type GpsStartup = {
  phase: GpsPhase;
  /** Start watchPosition without waiting for a tap. */
  autoStart: boolean;
};

function storageGet(store: Storage, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(store: Storage, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch {
    /* private mode / blocked storage */
  }
}

function storageRemove(store: Storage, key: string): void {
  try {
    store.removeItem(key);
  } catch {
    /* private mode / blocked storage */
  }
}

export function readGpsGrantedFlag(): boolean {
  if (typeof window === "undefined") return false;
  return storageGet(window.localStorage, GPS_GRANTED_KEY) === "1";
}

export function writeGpsGrantedFlag(): void {
  if (typeof window === "undefined") return;
  storageSet(window.localStorage, GPS_GRANTED_KEY, "1");
}

export function clearGpsGrantedFlag(): void {
  if (typeof window === "undefined") return;
  storageRemove(window.localStorage, GPS_GRANTED_KEY);
}

export function readGpsPromptDismissed(): boolean {
  if (typeof window === "undefined") return false;
  return storageGet(window.sessionStorage, GPS_PROMPT_DISMISSED_KEY) === "1";
}

export function writeGpsPromptDismissed(): void {
  if (typeof window === "undefined") return;
  storageSet(window.sessionStorage, GPS_PROMPT_DISMISSED_KEY, "1");
}

/**
 * Epoch milliseconds for a geolocation timestamp.
 * Missing clocks fall back to `now`. Second-based values are scaled up.
 * Far-future timestamps are clamped so one skewed sample cannot poison ordering.
 */
export function normalizeGpsTimestamp(
  timestamp: number | null | undefined,
  now: number
): number {
  if (timestamp == null || !Number.isFinite(timestamp) || timestamp <= 0) return now;
  const ms = timestamp < 1e12 ? timestamp * 1000 : timestamp;
  if (ms > now + 5_000) return now;
  return ms;
}

/** True when a fix is clearly cached or older than the last one we kept. */
export function isStaleGpsFix(
  timestampMs: number,
  now: number,
  lastAcceptedMs: number | null
): boolean {
  if (now - timestampMs > GPS_STALE_MS) return true;
  if (lastAcceptedMs != null && timestampMs + 750 < lastAcceptedMs) return true;
  return false;
}

export function isPermissionDenied(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === "object" && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (code === 1 || code === "1" || code === "PERMISSION_DENIED") return true;
  }
  const message =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? err.message
        : "";
  return /denied/i.test(message) && /permission|location/i.test(message);
}

/**
 * Decide whether this visit may start GPS before a tap.
 * Granted permission starts immediately. A stored success flag also starts
 * when the Permissions API is missing or still reports "prompt" (iOS Safari).
 * Denied permission never auto-starts and clears the flag.
 * First-time visitors stay on "prompt" so the page does not cold-prompt.
 */
export async function resolveGpsStartup(): Promise<GpsStartup> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return { phase: "unsupported", autoStart: false };
  }

  let permissionState: PermissionState | null = null;
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({
        name: "geolocation" as PermissionName,
      });
      permissionState = status.state;
    }
  } catch {
    permissionState = null;
  }

  if (permissionState === "granted") {
    return { phase: "granted", autoStart: true };
  }
  if (permissionState === "denied") {
    clearGpsGrantedFlag();
    return { phase: "denied", autoStart: false };
  }

  if (readGpsGrantedFlag()) {
    return { phase: "granted", autoStart: true };
  }
  return { phase: "prompt", autoStart: false };
}
