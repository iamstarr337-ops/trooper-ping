import { asFiniteNumber, cleanText, fetchJson } from "./fetch";
import { Camera, STATE_CREDITS } from "./types";

const MD_URL =
  "https://chartexp1.sha.maryland.gov/CHARTExportClientService/getCameraMapDataJSON.do";

interface MdCamera {
  id?: string;
  name?: string;
  description?: string;
  lat?: number;
  lon?: number;
  cctvIp?: string;
  routePrefix?: string;
  routeNumber?: string | number;
  opStatus?: string;
}

interface MdPayload {
  data?: MdCamera[];
}

export async function fetchMarylandCameras(): Promise<Camera[]> {
  const data = await fetchJson<MdPayload>(MD_URL);
  const rows = data.data;
  if (!Array.isArray(rows)) {
    throw new Error("CHART cameras: unexpected payload");
  }
  const credit = STATE_CREDITS.MD;
  const out: Camera[] = [];
  for (const row of rows) {
    const lat = asFiniteNumber(row.lat);
    const lng = asFiniteNumber(row.lon);
    if (lat == null || lng == null || !row.id) continue;
    const host = cleanText(row.cctvIp);
    const stream = host
      ? `https://${host.replace(/^https?:\/\//, "")}/rtplive/${row.id}/playlist.m3u8`
      : null;
    out.push({
      id: `md-${row.id}`,
      state: "MD",
      name:
        cleanText(row.description) ||
        cleanText(row.name) ||
        `MD camera ${row.id}`,
      lat,
      lng,
      snapshotUrl: null,
      videoUrl: stream,
      credit,
      sourceUrl: "https://chart.maryland.gov/",
    });
  }
  return out;
}
