/** Hosts allowed for the HTTPS image proxy. Never treat this as an open proxy. */
export const IMAGE_PROXY_HOSTS = new Set([
  "cctv.cdn.goakamai.org",
  "cdn.goakamai.org",
  "goakamai.org",
  "ss.nmroads.com",
]);

export function isAllowedProxyUrl(raw: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (IMAGE_PROXY_HOSTS.has(host)) return parsed;
  if (host.endsWith(".goakamai.org")) return parsed;
  return null;
}

/** Route mixed-content HTTP snapshots through the allowlisted HTTPS proxy. */
export function maybeProxySnapshotUrl(
  url: string | null | undefined
): string | null {
  if (!url) return null;
  const allowed = isAllowedProxyUrl(url);
  if (!allowed) return url;
  if (allowed.protocol === "https:") return url;
  return `/api/cameras/proxy?url=${encodeURIComponent(url)}`;
}
