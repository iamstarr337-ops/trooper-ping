import { asFiniteNumber, cleanText, fetchJson } from "./fetch";
import { maybeProxySnapshotUrl } from "./proxyAllowlist";
import { Camera, STATE_CREDITS } from "./types";

const NM_URL = "https://servicev4.nmroads.com/RealMapWAR/GetCameraInfo";

interface NmCamera {
  name?: string;
  title?: string;
  lat?: number;
  lon?: number;
  enabled?: boolean;
  snapshotFile?: string | null;
}

interface NmPayload {
  cameraInfo?: NmCamera[];
}

export async function fetchNewMexicoCameras(): Promise<Camera[]> {
  const data = await fetchJson<NmPayload>(NM_URL);
  const rows = data.cameraInfo;
  if (!Array.isArray(rows)) {
    throw new Error("NMRoads cameras: unexpected payload");
  }
  const credit = STATE_CREDITS.NM;
  const out: Camera[] = [];
  for (const row of rows) {
    if (row.enabled === false) continue;
    const lat = asFiniteNumber(row.lat);
    const lng = asFiniteNumber(row.lon);
    if (lat == null || lng == null || !row.name) continue;
    out.push({
      id: `nm-${row.name}`,
      state: "NM",
      name: cleanText(row.title) || row.name,
      lat,
      lng,
      snapshotUrl: maybeProxySnapshotUrl(row.snapshotFile),
      videoUrl: null,
      credit,
      sourceUrl: "https://nmroads.com/",
    });
  }
  return out;
}
