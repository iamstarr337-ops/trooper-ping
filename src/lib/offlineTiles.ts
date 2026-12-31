/**
 * OpenFreeMap corridor tile lists for the active route.
 * Terms: each download ≤ 3,000 tiles and ≤ 50 MB, ≤ 4 parallel requests,
 * started by the user. Esri satellite tiles are never bulk-cached.
 */

export const OPENFREEMAP_TILE_HOST = "tiles.openfreemap.org";
export const MAX_OFFLINE_TILES = 3000;
export const MAX_OFFLINE_BYTES = 50 * 1024 * 1024;
export const TILE_FETCH_CONCURRENCY = 4;
export const CORRIDOR_METERS = 700;

const STYLE_URLS = [
  "https://tiles.openfreemap.org/styles/liberty",
  "https://tiles.openfreemap.org/styles/dark",
  "https://tiles.openfreemap.org/planet",
  "https://tiles.openfreemap.org/sprites/ofm_f384/ofm.json",
  "https://tiles.openfreemap.org/sprites/ofm_f384/ofm.png",
  "https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.json",
  "https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.png",
];

export function lngLatToTile(
  lng: number,
  lat: number,
  zoom: number
): { x: number; y: number; z: number } {
  const z = Math.max(0, Math.min(22, Math.floor(zoom)));
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    z,
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

function metersPerTile(lat: number, zoom: number): number {
  return (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

export function corridorTileUrls(
  coordinates: [number, number][],
  tileTemplate: string
): string[] {
  if (coordinates.length < 2) return [];
  const zooms = [11, 12, 13, 14, 15];
  const seen = new Set<string>();
  const urls: string[] = [];

  const pushTile = (z: number, x: number, y: number) => {
    const n = 2 ** z;
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    const key = `${z}/${x}/${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    urls.push(
      tileTemplate
        .replace("{z}", String(z))
        .replace("{x}", String(x))
        .replace("{y}", String(y))
    );
  };

  for (const zoom of zooms) {
    const step = Math.max(1, Math.floor(coordinates.length / 80));
    for (let i = 0; i < coordinates.length; i += step) {
      const [lng, lat] = coordinates[i];
      const tile = lngLatToTile(lng, lat, zoom);
      const radius = Math.max(
        1,
        Math.ceil(CORRIDOR_METERS / Math.max(80, metersPerTile(lat, zoom)))
      );
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          pushTile(tile.z, tile.x + dx, tile.y + dy);
          if (urls.length >= MAX_OFFLINE_TILES) return urls;
        }
      }
    }
    const last = coordinates[coordinates.length - 1];
    const end = lngLatToTile(last[0], last[1], zoom);
    pushTile(end.z, end.x, end.y);
    if (urls.length >= MAX_OFFLINE_TILES) return urls;
  }
  return urls;
}

export async function resolveOpenFreeMapTileTemplate(): Promise<string> {
  try {
    const res = await fetch("https://tiles.openfreemap.org/planet");
    if (res.ok) {
      const json = (await res.json()) as { tiles?: string[] };
      if (json.tiles?.[0]) return json.tiles[0];
    }
  } catch {
    /* fall through */
  }
  return "https://tiles.openfreemap.org/planet/latest/{z}/{x}/{y}.pbf";
}

export function styleAssetUrls(): string[] {
  return STYLE_URLS.slice();
}

export function isOpenFreeMapTileUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== OPENFREEMAP_TILE_HOST) return false;
    return (
      parsed.pathname.includes("/planet/") ||
      parsed.pathname.endsWith(".pbf") ||
      parsed.pathname.includes("/natural_earth/") ||
      parsed.pathname.includes("/sprites/") ||
      parsed.pathname.includes("/fonts/") ||
      parsed.pathname.includes("/styles/")
    );
  } catch {
    return false;
  }
}
