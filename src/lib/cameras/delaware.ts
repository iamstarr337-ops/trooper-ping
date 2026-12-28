import { asFiniteNumber, cleanText, fetchJson } from "./fetch";
import { Camera, STATE_CREDITS } from "./types";

const DE_URL = "https://tmc.deldot.gov/json/videocamera.json";

interface DeCamera {
  id?: string;
  title?: string;
  lat?: number;
  lon?: number;
  enabled?: boolean;
  urls?: { m3u8?: string; m3u8s?: string };
}

interface DePayload {
  videoCameras?: DeCamera[];
}

export async function fetchDelawareCameras(): Promise<Camera[]> {
  const data = await fetchJson<DePayload>(DE_URL);
  const rows = data.videoCameras;
  if (!Array.isArray(rows)) {
    throw new Error("DelDOT cameras: unexpected payload");
  }
  const credit = STATE_CREDITS.DE;
  const out: Camera[] = [];
  for (const row of rows) {
    if (row.enabled === false) continue;
    const lat = asFiniteNumber(row.lat);
    const lng = asFiniteNumber(row.lon);
    if (lat == null || lng == null || !row.id) continue;
    const stream = row.urls?.m3u8s || row.urls?.m3u8 || null;
    out.push({
      id: `de-${row.id}`,
      state: "DE",
      name: cleanText(row.title) || `DE ${row.id}`,
      lat,
      lng,
      snapshotUrl: null,
      videoUrl: stream,
      credit,
      sourceUrl: "https://deldot.gov/",
    });
  }
  return out;
}
