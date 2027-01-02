import type { Ping, PingType } from "./types";
import { isPingType } from "./types";
import { readDocUnsafe, withDocLock, writeDocUnsafe } from "./appStore";
import { demoModeEnabled } from "./demoMode";

const MAX_HISTORY = 20_000;
const HISTORY_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

/** Anonymized sighting kept after a live ping expires. No reporter identity. */
export interface HistoryPing {
  lat: number;
  lng: number;
  type: PingType;
  createdAt: string;
  /** Local demo/seed row. Never counted in public social-proof stats. */
  demo?: boolean;
}

export function seedHistory(): HistoryPing[] {
  const now = Date.now();
  const spots: Array<[number, number, PingType]> = [
    [30.2849, -97.7341, "moving"],
    [30.2505, -97.7472, "parked"],
    [30.3072, -97.7559, "moving"],
    [30.229, -97.796, "parked"],
    [30.3184, -97.7048, "speed_check"],
    [30.398, -97.727, "moving"],
    [30.265, -97.69, "parked"],
    [30.2711, -97.7437, "speed_check"],
    [30.332, -97.721, "moving"],
    [30.21, -97.76, "parked"],
    [30.355, -97.705, "speed_check"],
    [30.245, -97.78, "moving"],
  ];
  const out: HistoryPing[] = [];
  for (let day = 0; day < 21; day += 1) {
    for (let i = 0; i < spots.length; i += 1) {
      const [lat, lng, type] = spots[i];
      const hourJitter = (i * 3 + day) % 24;
      const created = new Date(now - day * 86_400_000);
      created.setHours(hourJitter, (i * 7) % 60, 0, 0);
      out.push({
        lat: lat + ((i % 5) - 2) * 0.004,
        lng: lng + ((day % 5) - 2) * 0.004,
        type,
        createdAt: created.toISOString(),
        demo: true,
      });
    }
  }
  return out;
}

export function normalizeHistory(raw: unknown): HistoryPing | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<HistoryPing>;
  if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) return null;
  const type: PingType = isPingType(item.type) ? item.type : "parked";
  const createdAt =
    typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString();
  return {
    lat: item.lat as number,
    lng: item.lng as number,
    type,
    createdAt,
    demo: item.demo === true ? true : undefined,
  };
}

function normalizeHistoryList(raw: unknown): HistoryPing[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => normalizeHistory(item))
    .filter((item): item is HistoryPing => item != null);
}

function pruneHistory(rows: HistoryPing[], now = Date.now()): HistoryPing[] {
  const kept = rows.filter((row) => {
    const t = new Date(row.createdAt).getTime();
    return Number.isFinite(t) && now - t <= HISTORY_MAX_AGE_MS;
  });
  if (kept.length <= MAX_HISTORY) return kept;
  return kept.slice(kept.length - MAX_HISTORY);
}

/** Boot-only: seed demo history when the store is missing or empty. */
export async function seedHistoryIfEmpty(): Promise<void> {
  const current = await readDocUnsafe<unknown>("ping-history");
  const normalized = pruneHistory(normalizeHistoryList(current));
  if (normalized.length > 0) {
    await writeDocUnsafe("ping-history", normalized);
    return;
  }
  if (demoModeEnabled()) {
    await writeDocUnsafe("ping-history", seedHistory());
    return;
  }
  if (!Array.isArray(current)) {
    await writeDocUnsafe("ping-history", []);
  }
}

export async function getPingHistory(): Promise<HistoryPing[]> {
  return withDocLock("ping-history", (current) => {
    let rows = pruneHistory(normalizeHistoryList(current));
    if (rows.length === 0 && demoModeEnabled()) rows = seedHistory();
    return { next: rows, result: rows };
  });
}

export async function archivePings(
  pings: Array<Pick<Ping, "lat" | "lng" | "type" | "createdAt" | "demo">>
): Promise<void> {
  if (pings.length === 0) return;
  await withDocLock("ping-history", (current) => {
    const history = pruneHistory(normalizeHistoryList(current));
    const base =
      history.length === 0 && demoModeEnabled() ? seedHistory() : history;
    for (const ping of pings) {
      if (!Number.isFinite(ping.lat) || !Number.isFinite(ping.lng)) continue;
      base.push({
        lat: ping.lat,
        lng: ping.lng,
        type: isPingType(ping.type) ? ping.type : "parked",
        createdAt: ping.createdAt,
        demo: ping.demo === true ? true : undefined,
      });
    }
    return { next: pruneHistory(base), result: undefined };
  });
}

export function livePingToHistory(
  ping: Pick<Ping, "lat" | "lng" | "type" | "createdAt">
): HistoryPing {
  return {
    lat: ping.lat,
    lng: ping.lng,
    type: ping.type,
    createdAt: ping.createdAt,
  };
}
