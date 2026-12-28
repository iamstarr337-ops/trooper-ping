import { Camera, CameraState, STATE_CREDITS } from "./types";
import {
  absolutizeUrl,
  cleanText,
  fetchJson,
  mapPool,
  parseWktPoint,
} from "./fetch";

interface IbiImage {
  imageUrl?: string | null;
  videoUrl?: string | null;
  disabled?: boolean;
  blocked?: boolean;
}

interface IbiCamera {
  id?: number | string;
  location?: string | null;
  nickname?: string | null;
  roadway?: string | null;
  direction?: string | null;
  state?: string | null;
  latLng?: { geography?: { wellKnownText?: string | null } };
  images?: IbiImage[];
}

interface IbiResponse {
  recordsTotal?: number;
  data?: IbiCamera[];
}

const PAGE_SIZE = 100;

function queryUrl(host: string, start: number, length: number): string {
  const query = JSON.stringify({
    columns: [{ data: null, name: "" }],
    order: [],
    start,
    length,
    search: { value: "" },
  });
  return `${host.replace(/\/$/, "")}/List/GetData/Cameras?query=${encodeURIComponent(query)}`;
}

export async function fetchIbi511Cameras(opts: {
  host: string;
  state: CameraState;
  /** Full state name used by shared New England 511 payloads. */
  filterStateName?: string;
}): Promise<Camera[]> {
  const first = await fetchJson<IbiResponse>(queryUrl(opts.host, 0, PAGE_SIZE));
  const total = Number(first.recordsTotal) || (first.data?.length ?? 0);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const restStarts = Array.from({ length: pages - 1 }, (_, i) => (i + 1) * PAGE_SIZE);
  const rest = await mapPool(restStarts, 2, async (start) => {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await fetchJson<IbiResponse>(queryUrl(opts.host, start, PAGE_SIZE));
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
    throw lastErr;
  });
  const rows = [...(first.data || []), ...rest.flatMap((p) => p.data || [])];
  const credit = STATE_CREDITS[opts.state];
  const prefix = opts.state.toLowerCase();
  const out: Camera[] = [];

  for (const row of rows) {
    if (opts.filterStateName) {
      const name = (row.state || "").trim().toLowerCase();
      if (name !== opts.filterStateName.toLowerCase()) continue;
    }
    const point = parseWktPoint(row.latLng?.geography?.wellKnownText);
    if (!point) continue;
    const image = (row.images || []).find((img) => !img.disabled && !img.blocked) ||
      row.images?.[0];
    const rawSnap = image?.imageUrl || null;
    const snapshotUrl = rawSnap ? absolutizeUrl(rawSnap, opts.host) : null;
    const videoUrl = image?.videoUrl || null;
    const id = row.id ?? "";
    if (id === "") continue;
    const location = cleanText(row.location);
    const nickname = cleanText(row.nickname);
    const roadway = cleanText(row.roadway);
    const name =
      (location && location.toUpperCase() !== "N/A" ? location : null) ||
      nickname ||
      roadway ||
      `${opts.state} camera ${id}`;
    out.push({
      id: `${prefix}-${id}`,
      state: opts.state,
      name,
      lat: point.lat,
      lng: point.lng,
      snapshotUrl,
      videoUrl,
      credit,
      sourceUrl: `${opts.host.replace(/\/$/, "")}/`,
    });
  }
  return out;
}
