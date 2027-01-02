import { isDemoHistoryPing, isDemoLivePing } from "./demoReports";
import { getVisibleStoredPings } from "./store";
import { getPingHistory, livePingToHistory, type HistoryPing } from "./pingHistory";
import {
  HEATMAP_SPARSE_MIN,
  LITE_HEATMAP_MAX_ZOOM,
  PRO_HEATMAP_MAX_ZOOM,
  type HeatCell,
  type HeatmapFilter,
} from "./heatmapShared";

export type { HeatCell, HeatmapFilter };
export {
  HEATMAP_SPARSE_MIN,
  LITE_HEATMAP_MAX_ZOOM,
  PRO_HEATMAP_MAX_ZOOM,
  isHeatmapFilter,
} from "./heatmapShared";

export interface HeatmapPayload {
  filter: HeatmapFilter;
  detail: "low" | "full";
  sparse: boolean;
  cells: HeatCell[];
  reportCount: number;
  maxZoom: number;
}

const LITE_GRID = 0.08;
const PRO_GRID = 0.012;

function zonedParts(
  iso: string,
  timeZone: string
): { weekday: number; hour: number } | null {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "numeric",
      hourCycle: "h23",
    });
    const parts = fmt.formatToParts(date);
    const weekdayName = parts.find((p) => p.type === "weekday")?.value;
    const hourRaw = parts.find((p) => p.type === "hour")?.value;
    const weekdayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const weekday = weekdayName ? weekdayMap[weekdayName] : undefined;
    const hour = hourRaw != null ? Number(hourRaw) : NaN;
    if (weekday == null || !Number.isFinite(hour)) return null;
    return { weekday, hour };
  } catch {
    return {
      weekday: date.getUTCDay(),
      hour: date.getUTCHours(),
    };
  }
}

function hourDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 24;
  return Math.min(diff, 24 - diff);
}

export function matchesHeatmapFilter(
  createdAt: string,
  filter: HeatmapFilter,
  now: Date,
  timeZone: string
): boolean {
  if (filter === "all") return true;
  const ping = zonedParts(createdAt, timeZone);
  const current = zonedParts(now.toISOString(), timeZone);
  if (!ping || !current) return false;

  if (filter === "now") {
    return ping.weekday === current.weekday && hourDistance(ping.hour, current.hour) <= 2;
  }
  if (filter === "weekends") {
    return ping.weekday === 0 || ping.weekday === 6;
  }
  const weekday = ping.weekday >= 1 && ping.weekday <= 5;
  const night = ping.hour >= 18 || ping.hour < 6;
  return weekday && night;
}

function snap(value: number, grid: number): number {
  return Math.round(value / grid) * grid;
}

async function collectReports(): Promise<HistoryPing[]> {
  const history = (await getPingHistory()).filter((row) => !isDemoHistoryPing(row));
  const live = (await getVisibleStoredPings())
    .filter((ping) => !isDemoLivePing(ping))
    .map(livePingToHistory);
  return [...history, ...live];
}

export async function buildHeatmap(options: {
  filter: HeatmapFilter;
  subscribed: boolean;
  timeZone?: string;
  now?: Date;
}): Promise<HeatmapPayload> {
  const timeZone =
    options.timeZone && options.timeZone.length < 80
      ? options.timeZone
      : "America/Chicago";
  const now = options.now ?? new Date();
  const reports = (await collectReports()).filter((row) =>
    matchesHeatmapFilter(row.createdAt, options.filter, now, timeZone)
  );

  const grid = options.subscribed ? PRO_GRID : LITE_GRID;
  const buckets = new Map<string, HeatCell>();
  for (const row of reports) {
    const lat = snap(row.lat, grid);
    const lng = snap(row.lng, grid);
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.weight += 1;
    } else {
      buckets.set(key, { lat, lng, weight: 1 });
    }
  }

  const cells = Array.from(buckets.values());
  return {
    filter: options.filter,
    detail: options.subscribed ? "full" : "low",
    sparse: reports.length < HEATMAP_SPARSE_MIN,
    cells,
    reportCount: reports.length,
    maxZoom: options.subscribed ? PRO_HEATMAP_MAX_ZOOM : LITE_HEATMAP_MAX_ZOOM,
  };
}
