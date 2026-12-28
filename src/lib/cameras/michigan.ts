import { asFiniteNumber, cleanText, fetchJson } from "./fetch";
import { Camera, STATE_CREDITS } from "./types";

const MI_URL = "https://mdotjboss.state.mi.us/MiDrive/camera/list";

interface MiCamera {
  route?: string;
  county?: string;
  location?: string;
  direction?: string;
  image?: string;
}

function parseLatLng(countyHtml: string | undefined): {
  lat: number;
  lng: number;
} | null {
  if (!countyHtml) return null;
  const latM = countyHtml.match(/[?&]lat=([+-]?\d+(?:\.\d+)?)/i);
  const lngM = countyHtml.match(/[?&]lon=([+-]?\d+(?:\.\d+)?)/i);
  const lat = asFiniteNumber(latM?.[1]);
  const lng = asFiniteNumber(lngM?.[1]);
  if (lat == null || lng == null) return null;
  return { lat, lng };
}

function parseImage(imageHtml: string | undefined): {
  id: string | null;
  src: string | null;
} {
  if (!imageHtml) return { id: null, src: null };
  const idM = imageHtml.match(/\bid=["']?(\d+)Img["']?/i);
  const srcM = imageHtml.match(/\bsrc=["']([^"']+)["']/i);
  return { id: idM?.[1] || null, src: srcM?.[1] || null };
}

export async function fetchMichiganCameras(): Promise<Camera[]> {
  const data = await fetchJson<MiCamera[]>(MI_URL);
  if (!Array.isArray(data)) {
    throw new Error("Mi Drive cameras: unexpected payload");
  }
  const credit = STATE_CREDITS.MI;
  const out: Camera[] = [];
  data.forEach((row, index) => {
    const point = parseLatLng(row.county);
    if (!point) return;
    const image = parseImage(row.image);
    const id = image.id || String(index);
    const name =
      cleanText(`${row.route || ""} ${row.location || ""}`) ||
      `MI camera ${id}`;
    out.push({
      id: `mi-${id}`,
      state: "MI",
      name,
      lat: point.lat,
      lng: point.lng,
      snapshotUrl: image.src,
      videoUrl: null,
      credit,
      sourceUrl: "https://mdotjboss.state.mi.us/MiDrive/map",
    });
  });
  return out;
}
