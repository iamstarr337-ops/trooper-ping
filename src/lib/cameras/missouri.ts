import { asFiniteNumber, cleanText, fetchJson } from "./fetch";
import { Camera, STATE_CREDITS } from "./types";

const MO_URL =
  "https://traveler.modot.org/timconfig/feed/desktop/StreamingCams2.json";

interface MoCamera {
  location?: string;
  x?: number;
  y?: number;
  html?: string | null;
  err?: boolean;
}

export async function fetchMissouriCameras(): Promise<Camera[]> {
  const data = await fetchJson<MoCamera[]>(MO_URL);
  if (!Array.isArray(data)) {
    throw new Error("MoDOT cameras: unexpected payload");
  }
  const credit = STATE_CREDITS.MO;
  const out: Camera[] = [];
  data.forEach((row, index) => {
    if (row.err) return;
    const lat = asFiniteNumber(row.y);
    const lng = asFiniteNumber(row.x);
    if (lat == null || lng == null) return;
    const slug = cleanText(row.location) || String(index);
    const name = slug.replace(/_/g, " ");
    const stream =
      row.html && /^https?:\/\//i.test(row.html) ? row.html : null;
    out.push({
      id: `mo-${index}-${slug.replace(/[^\w.-]+/g, "_")}`,
      state: "MO",
      name,
      lat,
      lng,
      snapshotUrl: null,
      videoUrl: stream,
      credit,
      sourceUrl: "https://traveler.modot.org/",
    });
  });
  return out;
}
