/** On-device IndexedDB store for the active trip, pings, and road alerts. */

import type { NavProvider, NavRoute } from "@/lib/navigation";
import type { Ping } from "@/lib/types";
import type { RoadAlert } from "@/lib/roadAlertTypes";

const DB_NAME = "trooperping-offline";
const DB_VERSION = 1;
const ROUTE_STORE = "routes";
const PING_STORE = "pings";
const ALERT_STORE = "alerts";
const META_STORE = "meta";

export const MAX_SAVED_ROUTES = 3;
export const ROUTE_TTL_MS = 12 * 60 * 60 * 1000;
export const PING_TTL_MS = 2 * 60 * 60 * 1000;
export const ALERT_TTL_MS = 30 * 60 * 1000;

export interface SavedTrip {
  id: string;
  savedAt: number;
  lastActiveAt: number;
  destination: { lat: number; lng: number; name: string };
  origin: { lat: number; lng: number };
  route: NavRoute;
  provider: NavProvider;
  trafficAware: boolean;
  navigating: boolean;
  ended?: boolean;
  arrived?: boolean;
  remainingMeters?: number | null;
}

const TRIP_STORAGE_KEYS = ["tp-active-trip", "tp-nav-trip", "tp-mapbox-trip"];

interface Timed<T> {
  id: string;
  savedAt: number;
  payload: T;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexeddb_unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ROUTE_STORE)) {
        db.createObjectStore(ROUTE_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(PING_STORE)) {
        db.createObjectStore(PING_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(ALERT_STORE)) {
        db.createObjectStore(ALERT_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("indexeddb_open_failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("indexeddb_tx_failed"));
    tx.onabort = () => reject(tx.error || new Error("indexeddb_tx_aborted"));
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("indexeddb_req_failed"));
  });
}

async function withStore<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => Promise<T> | T
): Promise<T> {
  const db = await openDb();
  try {
    const tx = db.transaction(store, mode);
    const result = await fn(tx.objectStore(store));
    await txDone(tx);
    return result;
  } finally {
    db.close();
  }
}

function tripId(route: NavRoute, dest: { lat: number; lng: number }): string {
  const start = route.geometry.coordinates[0];
  return [
    dest.lat.toFixed(4),
    dest.lng.toFixed(4),
    start ? start[1].toFixed(4) : "0",
    start ? start[0].toFixed(4) : "0",
    route.distanceMeters,
  ].join(":");
}

function tripStamp(trip: SavedTrip): number {
  return Math.max(trip.savedAt || 0, trip.lastActiveAt || 0);
}

function clearTripWebStorage(): void {
  if (typeof window === "undefined") return;
  for (const key of TRIP_STORAGE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* private mode */
    }
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      /* private mode */
    }
  }
}

export async function saveActiveTrip(
  trip: Omit<SavedTrip, "id" | "savedAt" | "lastActiveAt" | "ended"> & {
    arrived?: boolean;
  }
): Promise<SavedTrip> {
  const now = Date.now();
  const record: SavedTrip = {
    ...trip,
    id: tripId(trip.route, trip.destination),
    savedAt: now,
    lastActiveAt: now,
    ended: false,
    arrived: Boolean(trip.arrived),
  };
  await withStore(ROUTE_STORE, "readwrite", async (store) => {
    store.put(record);
    const all = (await reqToPromise(store.getAll())) as SavedTrip[];
    const fresh = all
      .filter((row) => now - tripStamp(row) <= ROUTE_TTL_MS)
      .sort((a, b) => tripStamp(b) - tripStamp(a));
    const keep = new Set(fresh.slice(0, MAX_SAVED_ROUTES).map((row) => row.id));
    keep.add(record.id);
    for (const row of all) {
      if (!keep.has(row.id) || now - tripStamp(row) > ROUTE_TTL_MS) {
        store.delete(row.id);
      }
    }
  });
  await withStore(META_STORE, "readwrite", (store) => {
    store.put({ id: "activeTrip", savedAt: record.savedAt, payload: record.id });
  });
  return record;
}

export async function touchActiveTrip(): Promise<void> {
  try {
    const trip = await readActiveTrip();
    if (!trip || trip.ended || trip.arrived) return;
    const next: SavedTrip = { ...trip, lastActiveAt: Date.now() };
    await withStore(ROUTE_STORE, "readwrite", (store) => {
      store.put(next);
    });
    await withStore(META_STORE, "readwrite", (store) => {
      store.put({
        id: "activeTrip",
        savedAt: next.lastActiveAt,
        payload: next.id,
      });
    });
  } catch {
    /* private mode */
  }
}

export async function readActiveTrip(): Promise<SavedTrip | null> {
  try {
    const meta = (await withStore(META_STORE, "readonly", (store) =>
      reqToPromise(store.get("activeTrip"))
    )) as Timed<string> | undefined;
    const id = meta?.payload;
    if (!id) return null;
    const all = (await withStore(ROUTE_STORE, "readonly", (store) =>
      reqToPromise(store.getAll())
    )) as SavedTrip[];
    const now = Date.now();
    const hit = all.find((row) => row.id === id);
    if (!hit) return null;
    if (now - tripStamp(hit) > ROUTE_TTL_MS) return null;
    return hit;
  } catch {
    return null;
  }
}

export async function markActiveTripEnded(arrived = false): Promise<void> {
  try {
    const trip = await readActiveTrip();
    if (!trip) return;
    const next: SavedTrip = {
      ...trip,
      ended: true,
      arrived: arrived || Boolean(trip.arrived),
      lastActiveAt: Date.now(),
    };
    await withStore(ROUTE_STORE, "readwrite", (store) => {
      store.put(next);
    });
  } catch {
    /* private mode */
  }
}

export async function clearActiveTrip(): Promise<void> {
  clearTripWebStorage();
  try {
    const meta = (await withStore(META_STORE, "readonly", (store) =>
      reqToPromise(store.get("activeTrip"))
    )) as Timed<string> | undefined;
    const id = meta?.payload;
    await withStore(META_STORE, "readwrite", (store) => {
      store.delete("activeTrip");
    });
    await withStore(ROUTE_STORE, "readwrite", async (store) => {
      if (id) store.delete(id);
      const all = (await reqToPromise(store.getAll())) as SavedTrip[];
      for (const row of all) {
        store.delete(row.id);
      }
    });
  } catch {
    /* private mode */
  }
}

export async function saveRecentPings(pings: Ping[], counts: {
  nearbyCount: number;
  activeCount: number;
  gated: boolean;
}): Promise<void> {
  try {
    await withStore(PING_STORE, "readwrite", (store) => {
      store.put({
        id: "recent",
        savedAt: Date.now(),
        payload: { pings, ...counts },
      });
    });
  } catch {
    /* quota / private mode */
  }
}

export async function readRecentPings(): Promise<{
  pings: Ping[];
  nearbyCount: number;
  activeCount: number;
  gated: boolean;
} | null> {
  try {
    const row = await withStore(PING_STORE, "readonly", (store) =>
      reqToPromise(store.get("recent"))
    ) as Timed<{
      pings: Ping[];
      nearbyCount: number;
      activeCount: number;
      gated: boolean;
    }> | undefined;
    if (!row || Date.now() - row.savedAt > PING_TTL_MS) return null;
    return row.payload;
  } catch {
    return null;
  }
}

export async function saveRecentAlerts(alerts: RoadAlert[]): Promise<void> {
  try {
    await withStore(ALERT_STORE, "readwrite", (store) => {
      store.put({
        id: "recent",
        savedAt: Date.now(),
        payload: alerts.slice(0, 40),
      });
    });
  } catch {
    /* quota / private mode */
  }
}

export async function readRecentAlerts(): Promise<RoadAlert[] | null> {
  try {
    const row = await withStore(ALERT_STORE, "readonly", (store) =>
      reqToPromise(store.get("recent"))
    ) as Timed<RoadAlert[]> | undefined;
    if (!row || Date.now() - row.savedAt > ALERT_TTL_MS) return null;
    return Array.isArray(row.payload) ? row.payload : null;
  } catch {
    return null;
  }
}

export function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
