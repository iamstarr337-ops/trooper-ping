/** Client-safe helpers for in-app DOT camera playback. */

export function isHlsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes(".m3u8") ||
    lower.includes("/playlist.m3u8") ||
    lower.includes("application/vnd.apple.mpegurl") ||
    lower.includes("/camerastream/")
  );
}

export function looksLikeHtmlPage(url: string | null | undefined): boolean {
  if (!url) return false;
  return (
    /\.(aspx|html?|php)(\?|$)/i.test(url) ||
    url.includes("camerasite.aspx") ||
    url.includes("/Video/GetVideo/")
  );
}

export function isPlayableVideoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (looksLikeHtmlPage(url)) return false;
  return /^https?:\/\//i.test(url);
}

export function cameraNeedsResolve(camera: {
  id: string;
  state: string;
  snapshotUrl?: string | null;
  videoUrl?: string | null;
}): boolean {
  if (camera.state === "MS") return true;
  if (!camera.snapshotUrl && !camera.videoUrl) return true;
  if (camera.videoUrl && looksLikeHtmlPage(camera.videoUrl)) return true;
  if (camera.videoUrl && camera.videoUrl.includes("/CameraStream/")) return true;
  return false;
}

function unwrapProxySnapshot(url: string): string | null {
  if (!url.startsWith("/api/cameras/proxy?")) return null;
  try {
    const parsed = new URL(url, "https://trooperping.com");
    return parsed.searchParams.get("url");
  } catch {
    return null;
  }
}

/** Same-origin snapshot URL that cache-busts and avoids mixed content / hotlink blocks. */
export function snapshotRequestUrl(snapshotUrl: string, bust: number): string {
  const proxied = unwrapProxySnapshot(snapshotUrl);
  const source = proxied || snapshotUrl;
  if (source.startsWith("/api/cameras/tx/")) {
    const join = source.includes("?") ? "&" : "?";
    return `${source}${join}t=${bust}`;
  }
  if (source.startsWith("/")) {
    const join = source.includes("?") ? "&" : "?";
    return `${source}${join}t=${bust}`;
  }
  return `/api/cameras/snapshot?url=${encodeURIComponent(source)}&t=${bust}`;
}
