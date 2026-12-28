import { fetchPublicUrl } from "./ssrf";
import { CAMERA_USER_AGENT } from "./fetch";
import { getCameraById } from "./index";
import { fetchMississippiBubble } from "./mississippi";
import { isHlsUrl, looksLikeHtmlPage } from "./feed";
import {
  Camera,
  CREDIT_MS,
} from "./types";

const BUBBLE_BASE =
  "https://www.mdottraffic.com/mapbubbles/camerasite.aspx?site=";

async function resolvePlayableVideoUrl(
  url: string | null | undefined
): Promise<string | null> {
  if (!url || looksLikeHtmlPage(url)) return null;
  if (isHlsUrl(url) && url.toLowerCase().includes(".m3u8")) return url;
  if (!/^https?:\/\//i.test(url)) return url;

  try {
    const origin = new URL(url).origin;
    const res = await fetchPublicUrl(url, {
      method: "GET",
      timeoutMs: 6_000,
      headers: {
        Accept: "application/vnd.apple.mpegurl,application/x-mpegURL,*/*",
        "User-Agent": CAMERA_USER_AGENT,
        Referer: `${origin}/`,
      },
    });
    const finalUrl = res.url || url;
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (
      finalUrl.toLowerCase().includes(".m3u8") ||
      type.includes("mpegurl") ||
      type.includes("application/vnd.apple.mpegurl")
    ) {
      return finalUrl;
    }
    if (isHlsUrl(url)) return url;
    return url;
  } catch {
    return url;
  }
}

export async function resolveCameraFeed(id: string): Promise<Camera | null> {
  const msMatch = id.match(/^ms-(\d+)$/i);
  if (msMatch) {
    const siteId = msMatch[1];
    let base: Camera | null = null;
    try {
      base = await getCameraById(`ms-${siteId}`);
    } catch {
      base = null;
    }
    try {
      const bubble = await fetchMississippiBubble(siteId);
      return {
        id: `ms-${siteId}`,
        state: "MS",
        name: base?.name || `Camera site ${siteId}`,
        lat: base?.lat ?? 0,
        lng: base?.lng ?? 0,
        snapshotUrl: bubble.snapshotUrl,
        videoUrl: bubble.videoUrl,
        credit: base?.credit || CREDIT_MS,
        sourceUrl: base?.sourceUrl || `${BUBBLE_BASE}${siteId}`,
      };
    } catch {
      if (base) {
        return {
          ...base,
          snapshotUrl: base.snapshotUrl ?? null,
          videoUrl:
            base.videoUrl && !looksLikeHtmlPage(base.videoUrl)
              ? base.videoUrl
              : null,
        };
      }
      return {
        id: `ms-${siteId}`,
        state: "MS",
        name: `Camera site ${siteId}`,
        lat: 0,
        lng: 0,
        snapshotUrl: null,
        videoUrl: null,
        credit: CREDIT_MS,
        sourceUrl: `${BUBBLE_BASE}${siteId}`,
      };
    }
  }

  const camera = await getCameraById(id);
  if (!camera) return null;
  const videoUrl = await resolvePlayableVideoUrl(camera.videoUrl);
  return { ...camera, videoUrl };
}
