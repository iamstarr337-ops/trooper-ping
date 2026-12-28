import { asFiniteNumber, cleanText, fetchJson } from "./fetch";
import { Camera, STATE_CREDITS } from "./types";

const AL_URL = "https://api.algotraffic.com/v4.0/Cameras";

interface AlCamera {
  id?: number | string;
  snapshotImageUrl?: string | null;
  playbackUrls?: { hls?: string | null } | { url?: string }[] | null;
  location?: {
    latitude?: number;
    longitude?: number;
    displayRouteDesignator?: string;
    displayCrossStreet?: string;
    direction?: string;
  };
}

function hlsUrl(playback: AlCamera["playbackUrls"]): string | null {
  if (!playback) return null;
  if (Array.isArray(playback)) {
    const hit = playback.find((p) => (p.url || "").includes(".m3u8"));
    return hit?.url || playback[0]?.url || null;
  }
  return playback.hls || null;
}

export async function fetchAlabamaCameras(): Promise<Camera[]> {
  const data = await fetchJson<AlCamera[]>(AL_URL);
  if (!Array.isArray(data)) {
    throw new Error("ALDOT cameras: unexpected payload");
  }
  const credit = STATE_CREDITS.AL;
  const out: Camera[] = [];
  for (const row of data) {
    const lat = asFiniteNumber(row.location?.latitude);
    const lng = asFiniteNumber(row.location?.longitude);
    if (lat == null || lng == null || row.id == null) continue;
    const route = cleanText(row.location?.displayRouteDesignator);
    const cross = cleanText(row.location?.displayCrossStreet);
    const name =
      route && cross ? `${route} @ ${cross}` : route || cross || `AL ${row.id}`;
    out.push({
      id: `al-${row.id}`,
      state: "AL",
      name,
      lat,
      lng,
      snapshotUrl: row.snapshotImageUrl || null,
      videoUrl: hlsUrl(row.playbackUrls),
      credit,
      sourceUrl: "https://algotraffic.com/",
    });
  }
  return out;
}
