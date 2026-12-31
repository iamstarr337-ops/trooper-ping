/**
 * Cheap US state lookup from coordinates. Bounding boxes overlap at borders;
 * the closest state centroid wins. No network reverse-geocode.
 */

export interface StateBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

interface StateBox extends StateBounds {
  code: string;
  lat: number;
  lng: number;
}

const US_STATES: StateBox[] = [
  { code: "AL", minLat: 30.14, maxLat: 35.01, minLng: -88.48, maxLng: -84.89, lat: 32.8, lng: -86.8 },
  { code: "AK", minLat: 51.2, maxLat: 71.5, minLng: -179.2, maxLng: -129.9, lat: 64.2, lng: -153.4 },
  { code: "AZ", minLat: 31.33, maxLat: 37.01, minLng: -114.82, maxLng: -109.04, lat: 34.3, lng: -111.7 },
  { code: "AR", minLat: 33.0, maxLat: 36.5, minLng: -94.62, maxLng: -89.64, lat: 34.9, lng: -92.4 },
  { code: "CA", minLat: 32.53, maxLat: 42.01, minLng: -124.42, maxLng: -114.13, lat: 37.2, lng: -119.3 },
  { code: "CO", minLat: 36.99, maxLat: 41.01, minLng: -109.06, maxLng: -102.04, lat: 39.0, lng: -105.5 },
  { code: "CT", minLat: 40.98, maxLat: 42.05, minLng: -73.73, maxLng: -71.78, lat: 41.6, lng: -72.7 },
  { code: "DE", minLat: 38.45, maxLat: 39.84, minLng: -75.79, maxLng: -75.05, lat: 39.0, lng: -75.5 },
  { code: "DC", minLat: 38.79, maxLat: 38.996, minLng: -77.12, maxLng: -76.91, lat: 38.9, lng: -77.0 },
  { code: "FL", minLat: 24.52, maxLat: 31.0, minLng: -87.63, maxLng: -80.03, lat: 28.6, lng: -82.4 },
  { code: "GA", minLat: 30.36, maxLat: 35.0, minLng: -85.61, maxLng: -80.84, lat: 32.7, lng: -83.4 },
  { code: "HI", minLat: 18.91, maxLat: 22.24, minLng: -160.25, maxLng: -154.8, lat: 20.8, lng: -157.5 },
  { code: "ID", minLat: 41.99, maxLat: 49.0, minLng: -117.24, maxLng: -111.04, lat: 44.4, lng: -114.6 },
  { code: "IL", minLat: 36.97, maxLat: 42.51, minLng: -91.51, maxLng: -87.02, lat: 40.0, lng: -89.2 },
  { code: "IN", minLat: 37.77, maxLat: 41.76, minLng: -88.1, maxLng: -84.78, lat: 39.9, lng: -86.3 },
  { code: "IA", minLat: 40.37, maxLat: 43.51, minLng: -96.64, maxLng: -90.14, lat: 42.1, lng: -93.5 },
  { code: "KS", minLat: 36.99, maxLat: 40.0, minLng: -102.05, maxLng: -94.59, lat: 38.5, lng: -98.3 },
  { code: "KY", minLat: 36.5, maxLat: 39.15, minLng: -89.57, maxLng: -81.96, lat: 37.5, lng: -85.3 },
  { code: "LA", minLat: 28.93, maxLat: 33.02, minLng: -94.04, maxLng: -88.82, lat: 31.0, lng: -92.0 },
  { code: "ME", minLat: 43.06, maxLat: 47.46, minLng: -71.08, maxLng: -66.95, lat: 45.4, lng: -69.2 },
  { code: "MD", minLat: 37.91, maxLat: 39.72, minLng: -79.49, maxLng: -75.05, lat: 39.0, lng: -76.8 },
  { code: "MA", minLat: 41.24, maxLat: 42.89, minLng: -73.51, maxLng: -69.93, lat: 42.3, lng: -71.8 },
  { code: "MI", minLat: 41.7, maxLat: 48.31, minLng: -90.42, maxLng: -82.41, lat: 44.3, lng: -85.4 },
  { code: "MN", minLat: 43.5, maxLat: 49.38, minLng: -97.24, maxLng: -89.49, lat: 46.3, lng: -94.3 },
  { code: "MS", minLat: 30.17, maxLat: 35.0, minLng: -91.66, maxLng: -88.1, lat: 32.7, lng: -89.7 },
  { code: "MO", minLat: 35.99, maxLat: 40.61, minLng: -95.77, maxLng: -89.1, lat: 38.4, lng: -92.5 },
  { code: "MT", minLat: 44.36, maxLat: 49.0, minLng: -116.05, maxLng: -104.04, lat: 47.0, lng: -109.6 },
  { code: "NE", minLat: 39.99, maxLat: 43.0, minLng: -104.05, maxLng: -95.31, lat: 41.5, lng: -99.8 },
  { code: "NV", minLat: 35.0, maxLat: 42.0, minLng: -120.01, maxLng: -114.04, lat: 39.3, lng: -116.6 },
  { code: "NH", minLat: 42.7, maxLat: 45.31, minLng: -72.56, maxLng: -70.61, lat: 43.7, lng: -71.6 },
  { code: "NJ", minLat: 38.93, maxLat: 41.36, minLng: -75.56, maxLng: -73.89, lat: 40.2, lng: -74.7 },
  { code: "NM", minLat: 31.33, maxLat: 37.0, minLng: -109.05, maxLng: -103.0, lat: 34.4, lng: -106.1 },
  { code: "NY", minLat: 40.5, maxLat: 45.02, minLng: -79.76, maxLng: -71.86, lat: 42.9, lng: -75.5 },
  { code: "NC", minLat: 33.84, maxLat: 36.59, minLng: -84.32, maxLng: -75.46, lat: 35.5, lng: -79.4 },
  { code: "ND", minLat: 45.93, maxLat: 49.0, minLng: -104.05, maxLng: -96.55, lat: 47.4, lng: -100.3 },
  { code: "OH", minLat: 38.4, maxLat: 41.98, minLng: -84.82, maxLng: -80.52, lat: 40.3, lng: -82.8 },
  { code: "OK", minLat: 33.62, maxLat: 37.0, minLng: -103.0, maxLng: -94.43, lat: 35.6, lng: -97.5 },
  { code: "OR", minLat: 41.99, maxLat: 46.29, minLng: -124.57, maxLng: -116.46, lat: 43.9, lng: -120.6 },
  { code: "PA", minLat: 39.72, maxLat: 42.27, minLng: -80.52, maxLng: -74.69, lat: 40.9, lng: -77.8 },
  { code: "RI", minLat: 41.15, maxLat: 42.02, minLng: -71.86, maxLng: -71.12, lat: 41.7, lng: -71.6 },
  { code: "SC", minLat: 32.03, maxLat: 35.22, minLng: -83.35, maxLng: -78.54, lat: 33.9, lng: -80.9 },
  { code: "SD", minLat: 42.48, maxLat: 45.95, minLng: -104.06, maxLng: -96.44, lat: 44.4, lng: -100.2 },
  { code: "TN", minLat: 34.98, maxLat: 36.68, minLng: -90.31, maxLng: -81.65, lat: 35.8, lng: -86.4 },
  { code: "TX", minLat: 25.84, maxLat: 36.5, minLng: -106.65, maxLng: -93.51, lat: 31.5, lng: -99.3 },
  { code: "UT", minLat: 36.99, maxLat: 42.0, minLng: -114.05, maxLng: -109.04, lat: 39.3, lng: -111.7 },
  { code: "VT", minLat: 42.73, maxLat: 45.02, minLng: -73.44, maxLng: -71.46, lat: 44.1, lng: -72.7 },
  { code: "VA", minLat: 36.54, maxLat: 39.47, minLng: -83.68, maxLng: -75.24, lat: 37.5, lng: -78.8 },
  { code: "WA", minLat: 45.54, maxLat: 49.0, minLng: -124.85, maxLng: -116.92, lat: 47.4, lng: -120.5 },
  { code: "WV", minLat: 37.2, maxLat: 40.64, minLng: -82.64, maxLng: -77.72, lat: 38.6, lng: -80.6 },
  { code: "WI", minLat: 42.49, maxLat: 47.08, minLng: -92.89, maxLng: -86.25, lat: 44.6, lng: -89.7 },
  { code: "WY", minLat: 40.99, maxLat: 45.01, minLng: -111.06, maxLng: -104.05, lat: 43.0, lng: -107.6 },
];

function inBox(lat: number, lng: number, box: StateBounds): boolean {
  return (
    lat >= box.minLat &&
    lat <= box.maxLat &&
    lng >= box.minLng &&
    lng <= box.maxLng
  );
}

export function boundsForState(code: string): StateBounds | null {
  const hit = US_STATES.find((state) => state.code === code.toUpperCase());
  if (!hit) return null;
  return {
    minLat: hit.minLat,
    maxLat: hit.maxLat,
    minLng: hit.minLng,
    maxLng: hit.maxLng,
  };
}

/** State codes whose boxes overlap a padded query box. */
export function statesIntersectingBounds(
  bounds: StateBounds,
  padDeg = 0.35
): string[] {
  const minLat = bounds.minLat - padDeg;
  const maxLat = bounds.maxLat + padDeg;
  const minLng = bounds.minLng - padDeg;
  const maxLng = bounds.maxLng + padDeg;
  const out: string[] = [];
  for (const state of US_STATES) {
    if (
      state.maxLat < minLat ||
      state.minLat > maxLat ||
      state.maxLng < minLng ||
      state.minLng > maxLng
    ) {
      continue;
    }
    out.push(state.code);
  }
  return out;
}

/** USPS code for a US point, or null when the lookup cannot place it. */
export function stateFromLatLng(lat: number, lng: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best: StateBox | null = null;
  let bestDist = Infinity;
  for (const state of US_STATES) {
    if (!inBox(lat, lng, state)) continue;
    const dLat = lat - state.lat;
    const dLng = lng - state.lng;
    const dist = dLat * dLat + dLng * dLng;
    if (dist < bestDist) {
      best = state;
      bestDist = dist;
    }
  }
  return best?.code ?? null;
}
