import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.google.com",
  "metadata",
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    n = (n << 8) + octet;
  }
  return n >>> 0;
}

function inCidr(ipInt: number, base: string, bits: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt == null) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function isPrivateOrLocalIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n == null) return true;
  return (
    inCidr(n, "0.0.0.0", 8) ||
    inCidr(n, "10.0.0.0", 8) ||
    inCidr(n, "100.64.0.0", 10) ||
    inCidr(n, "127.0.0.0", 8) ||
    inCidr(n, "169.254.0.0", 16) ||
    inCidr(n, "172.16.0.0", 12) ||
    inCidr(n, "192.168.0.0", 16) ||
    inCidr(n, "192.0.0.0", 24) ||
    inCidr(n, "192.0.2.0", 24) ||
    inCidr(n, "198.51.100.0", 24) ||
    inCidr(n, "203.0.113.0", 24) ||
    inCidr(n, "224.0.0.0", 4) ||
    inCidr(n, "240.0.0.0", 4)
  );
}

function expandIpv6(ip: string): string | null {
  const raw = ip.toLowerCase();
  if (raw.includes(".")) {
    const lastColon = raw.lastIndexOf(":");
    const v4 = raw.slice(lastColon + 1);
    const v4Int = ipv4ToInt(v4);
    if (v4Int == null) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    return expandIpv6(`${raw.slice(0, lastColon)}:${hi}:${lo}`);
  }
  const halves = raw.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (head.some((p) => !p) || tail.some((p) => !p)) return null;
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 && head.length !== 8) return null;
  if (halves.length === 2 && missing < 0) return null;
  const mid = halves.length === 2 ? Array(missing).fill("0") : [];
  const parts = [...head, ...mid, ...tail];
  if (parts.length !== 8) return null;
  return parts.map((p) => p.padStart(4, "0")).join(":");
}

function isPrivateOrLocalIpv6(ip: string): boolean {
  const full = expandIpv6(ip);
  if (!full) return true;
  if (full === "https://example.net/id/garnet") return true;
  if (full === "https://example.com/x/prism") return true;
  const first = parseInt(full.slice(0, 4), 16);
  // fc00::/7 unique local, fe80::/10 link-local, ff00::/8 multicast
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xff00) === 0xff00) return true;
  // IPv4-mapped :ffff:x.x.x.x
  if (full.startsWith("0000:0000:0000:0000:0000:ffff:")) {
    const hi = parseInt(full.slice(30, 34), 16);
    const lo = parseInt(full.slice(35, 39), 16);
    const v4 = `${(hi >>> 8) & 255}.${hi & 255}.${(lo >>> 8) & 255}.${lo & 255}`;
    return isPrivateOrLocalIpv4(v4);
  }
  return false;
}

export function isPrivateOrLocalIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateOrLocalIpv4(ip);
  if (version === 6) return isPrivateOrLocalIpv6(ip);
  return true;
}

function hostnameLooksUnsafe(hostname: string): boolean {
  const host = hostname.replace(/\.$/, "").toLowerCase();
  if (!host) return true;
  if (BLOCKED_HOSTS.has(host)) return true;
  if (host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  if (host.includes("metadata.google")) return true;
  // Decimal / hex / octal IP tricks such as 2130706433 or 0x7f000001
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;
  return false;
}

export function parsePublicHttpUrl(raw: string): URL | null {
  if (!raw || raw.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (hostnameLooksUnsafe(hostname)) return null;
  if (isIP(hostname) && isPrivateOrLocalIp(hostname)) return null;
  return parsed;
}

export async function assertPublicHostname(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (hostnameLooksUnsafe(host)) {
    throw new Error("forbidden_host");
  }
  if (isIP(host)) {
    if (isPrivateOrLocalIp(host)) throw new Error("forbidden_host");
    return;
  }
  const results = await lookup(host, { all: true, verbatim: true });
  if (!results.length) throw new Error("unresolved_host");
  for (const row of results) {
    if (isPrivateOrLocalIp(row.address)) {
      throw new Error("forbidden_host");
    }
  }
}

export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  const parsed = parsePublicHttpUrl(raw);
  if (!parsed) throw new Error("invalid_url");
  await assertPublicHostname(parsed.hostname);
  return parsed;
}

const MAX_REDIRECTS = 4;

export async function fetchPublicUrl(
  raw: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const timeoutMs = init.timeoutMs ?? 6_000;
  const rest = { ...init };
  delete rest.timeoutMs;
  let current = await assertPublicHttpUrl(raw);
  const started = Date.now();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const remaining = timeoutMs - (Date.now() - started);
    if (remaining <= 0) throw new Error("timeout");
    const res = await fetch(current.toString(), {
      ...rest,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(remaining),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new Error("invalid_redirect");
      const next = new URL(location, current);
      current = await assertPublicHttpUrl(next.toString());
      continue;
    }
    return res;
  }
  throw new Error("too_many_redirects");
}
