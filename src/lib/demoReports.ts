/**
 * Identify local Austin demo seeds so social-proof counts stay honest.
 * New seeds are marked `demo: true`. Older files are matched by the
 * original seed coordinates / history grid.
 */

const COORD_EPS = 1e-6;

/** Live demo pings written by store.seedPings(). */
const LIVE_SEED_COORDS: Array<[number, number]> = [
  [30.2849, -97.7341],
  [30.2505, -97.7472],
  [30.3072, -97.7559],
  [30.229, -97.796],
  [30.3184, -97.7048],
  [30.398, -97.727],
  [30.265, -97.69],
];

/** History demo spots written by pingHistory.seedHistory(). */
const HISTORY_SEED_SPOTS: Array<[number, number]> = [
  [30.2849, -97.7341],
  [30.2505, -97.7472],
  [30.3072, -97.7559],
  [30.229, -97.796],
  [30.3184, -97.7048],
  [30.398, -97.727],
  [30.265, -97.69],
  [30.2711, -97.7437],
  [30.332, -97.721],
  [30.21, -97.76],
  [30.355, -97.705],
  [30.245, -97.78],
];

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= COORD_EPS;
}

function matchesLiveSeed(lat: number, lng: number): boolean {
  return LIVE_SEED_COORDS.some(
    ([seedLat, seedLng]) => near(lat, seedLat) && near(lng, seedLng)
  );
}

function matchesHistorySeedGrid(lat: number, lng: number): boolean {
  for (const [spotLat, spotLng] of HISTORY_SEED_SPOTS) {
    const dLat = lat - spotLat;
    const dLng = lng - spotLng;
    const iLat = Math.round(dLat / 0.004);
    const iLng = Math.round(dLng / 0.004);
    if (iLat < -2 || iLat > 2 || iLng < -2 || iLng > 2) continue;
    if (near(lat, spotLat + iLat * 0.004) && near(lng, spotLng + iLng * 0.004)) {
      return true;
    }
  }
  return false;
}

export function isDemoLivePing(ping: {
  lat: number;
  lng: number;
  demo?: boolean;
  reporterId?: string;
}): boolean {
  if (ping.demo === true) return true;
  if (ping.reporterId) return false;
  return matchesLiveSeed(ping.lat, ping.lng);
}

export function isDemoHistoryPing(row: {
  lat: number;
  lng: number;
  demo?: boolean;
}): boolean {
  if (row.demo === true) return true;
  return matchesHistorySeedGrid(row.lat, row.lng);
}
