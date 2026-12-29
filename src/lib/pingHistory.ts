import fs from "fs";
import path from "path";
import type { Ping, PingType } from "./types";
import { isPingType } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "ping-history.json");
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

function seedHistory(): HistoryPing[] {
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

function normalizeHistory(raw: unknown): HistoryPing | null {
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

function pruneHistory(rows: HistoryPing[], now = Date.now()): HistoryPing[] {
  const kept = rows.filter((row) => {
    const t = new Date(row.createdAt).getTime();
    return Number.isFinite(t) && now - t <= HISTORY_MAX_AGE_MS;
  });
  if (kept.length <= MAX_HISTORY) return kept;
  return kept.slice(kept.length - MAX_HISTORY);
}

function writeAll(rows: HistoryPing[]): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(rows, null, 2), "utf8");
}

function ensureHistory(): HistoryPing[] {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const seeds = seedHistory();
    writeAll(seeds);
    return seeds;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeds = seedHistory();
      writeAll(seeds);
      return seeds;
    }
    const normalized = parsed
      .map((item) => normalizeHistory(item))
      .filter((item): item is HistoryPing => item != null);
    const pruned = pruneHistory(normalized);
    if (pruned.length !== parsed.length) writeAll(pruned);
    return pruned;
  } catch {
    const seeds = seedHistory();
    writeAll(seeds);
    return seeds;
  }
}

export function getPingHistory(): HistoryPing[] {
  return ensureHistory();
}

export function archivePings(
  pings: Array<Pick<Ping, "lat" | "lng" | "type" | "createdAt" | "demo">>
): void {
  if (pings.length === 0) return;
  const history = ensureHistory();
  for (const ping of pings) {
    if (!Number.isFinite(ping.lat) || !Number.isFinite(ping.lng)) continue;
    history.push({
      lat: ping.lat,
      lng: ping.lng,
      type: isPingType(ping.type) ? ping.type : "parked",
      createdAt: ping.createdAt,
      demo: ping.demo === true ? true : undefined,
    });
  }
  writeAll(pruneHistory(history));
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
