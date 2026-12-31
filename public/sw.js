/* TrooperPing service worker: versioned app shell + OpenFreeMap corridor tiles. */
const SW_VERSION = "tp-offline-v1";
const SHELL_CACHE = `${SW_VERSION}-shell`;
const STATIC_CACHE = `${SW_VERSION}-static`;
const TILE_CACHE = `${SW_VERSION}-tiles`;
const TILE_META = `${SW_VERSION}-tile-meta`;

const SHELL_URLS = [
  "/",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/favicon.png",
  "/favicon-32.png",
  "/apple-touch-icon.png",
  "/brand/logo.png",
];

const MAX_TILE_BYTES = 50 * 1024 * 1024;
const MAX_TILES = 3000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        SHELL_URLS.map(async (url) => {
          try {
            const res = await fetch(url, { cache: "reload" });
            if (res.ok) await cache.put(url, res);
          } catch {
            /* offline install still proceeds with whatever is cached */
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("tp-offline-") && !key.startsWith(SW_VERSION))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "CACHE_ROUTE_TILES") {
    event.waitUntil(cacheRouteTiles(data.urls || [], data.styleUrls || [], event.source));
  }
  if (data.type === "TILE_CACHE_STATUS") {
    event.waitUntil(reportTileStatus(event.source));
  }
});

function isOpenFreeMap(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === "tiles.openfreemap.org";
  } catch {
    return false;
  }
}

function isEsri(url) {
  try {
    return new URL(url).hostname.endsWith("arcgisonline.com");
  } catch {
    return false;
  }
}

async function cacheRouteTiles(urls, styleUrls, source) {
  const cache = await caches.open(TILE_CACHE);
  const unique = [];
  const seen = new Set();
  for (const url of [...styleUrls, ...urls]) {
    if (typeof url !== "string" || seen.has(url) || !isOpenFreeMap(url)) continue;
    seen.add(url);
    unique.push(url);
    if (unique.length >= MAX_TILES) break;
  }

  let stored = 0;
  let bytes = 0;
  let failed = 0;
  const queue = unique.slice();

  async function worker() {
    while (queue.length) {
      const url = queue.shift();
      if (!url) return;
      if (bytes >= MAX_TILE_BYTES) return;
      try {
        const hit = await cache.match(url);
        if (hit) {
          stored += 1;
          continue;
        }
        const res = await fetch(url, { credentials: "omit" });
        if (!res.ok) {
          failed += 1;
          continue;
        }
        const buf = await res.clone().arrayBuffer();
        if (bytes + buf.byteLength > MAX_TILE_BYTES) {
          bytes = MAX_TILE_BYTES;
          return;
        }
        await cache.put(url, res);
        bytes += buf.byteLength;
        stored += 1;
      } catch {
        failed += 1;
      }
    }
  }

  await Promise.all([worker(), worker(), worker(), worker()]);
  const meta = await caches.open(TILE_META);
  await meta.put(
    "/__tp_tile_meta",
    new Response(
      JSON.stringify({
        version: SW_VERSION,
        stored,
        bytes,
        failed,
        requested: unique.length,
        savedAt: Date.now(),
      }),
      { headers: { "Content-Type": "application/json" } }
    )
  );
  if (source && source.postMessage) {
    source.postMessage({
      type: "ROUTE_TILES_CACHED",
      stored,
      bytes,
      failed,
      requested: unique.length,
    });
  }
}

async function reportTileStatus(source) {
  const meta = await caches.open(TILE_META);
  const hit = await meta.match("/__tp_tile_meta");
  const payload = hit ? await hit.json() : { stored: 0, bytes: 0 };
  if (source && source.postMessage) {
    source.postMessage({ type: "TILE_CACHE_STATUS", ...payload });
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/")) return;
    if (url.pathname === "/sw.js") return;

    if (req.mode === "navigate") {
      event.respondWith(networkFirstNavigation(req));
      return;
    }

    if (url.pathname.startsWith("/_next/static/") || SHELL_URLS.includes(url.pathname)) {
      event.respondWith(cacheFirst(req, STATIC_CACHE));
      return;
    }
    return;
  }

  if (isEsri(req.url)) {
    // Esri terms forbid systematic harvesting; rely on the browser HTTP cache.
    return;
  }

  if (isOpenFreeMap(req.url)) {
    event.respondWith(tileCacheFirst(req));
  }
});

async function networkFirstNavigation(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const fresh = await fetch(req);
    if (fresh.ok) {
      cache.put("/", fresh.clone());
    }
    return fresh;
  } catch {
    const cached = (await cache.match("/")) || (await cache.match(req));
    if (cached) return cached;
    return new Response("TrooperPing is offline.", {
      status: 503,
      headers: { "Content-Type": "text/plain" },
    });
  }
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function tileCacheFirst(req) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    return res;
  } catch (error) {
    if (hit) return hit;
    throw error;
  }
}
