# TrooperPing camera feeds — 34 state DOTs

**Updated:** 2026-12-28  
Coverage is loaded **per viewport / requested states**. A bare `GET /api/cameras` still defaults to **MS + TN** so older callers do not download ~40k cameras at once.

## App API
- `GET /api/cameras?meta=1` — `{ supportedStates }` for all 34 states
- `GET /api/cameras?states=CA,TX` — fetch only the listed states
- `GET /api/cameras?lat=&lng=&radiusKm=` — fetch supported states intersecting the radius
- `GET /api/cameras?minLat=&maxLat=&minLng=&maxLng=` — fetch states intersecting the viewport
- `GET /api/cameras/ms/:siteId` — MS snapshot/video resolution
- `GET /api/cameras/resolve?id=` — on-demand snapshot/HLS resolution (MS bubbles, MoDOT CameraStream redirects)
- `GET /api/cameras/:id` — detail (`ms-{N}`, `tn-{id}`, or `{state}-…`)
- `GET /api/cameras/proxy?url=` — HTTPS proxy for allowlisted HTTP snapshot hosts (HI GoAkamai, NMRoads)
- `GET /api/cameras/snapshot?url=` — SSRF-safe snapshot proxy for in-app live refresh (`Cache-Control: no-store`)
- `GET /api/cameras/tx/:id` — decode TxDOT base64 JPEG (`district|icdId`)

## Adapter families
- Existing: `tennessee.ts`, `mississippi.ts`
- IBI 511 JSON: AK, AZ, CT, FL, GA, ID, ME, NH, NV, PA, UT, VT, WI (`ibi511.ts`)
- ArcGIS: CA, HI, IA, IL, LA, NC, ND, OR, WA (`arcgis.ts` + `arcgisStates.ts`)
- Castle Rock / 511 GraphQL: IN, KS, NE (`graphql511.ts`)
- Dedicated: AL, DE, MD, MI, MO, NM, TX

## Runtime notes
- Per-state in-memory list cache ~7 minutes, LRU capped at 10 states
- At most 6 states fetched per request
- DOT fetches use `AbortSignal.timeout(10000)` and `Promise.allSettled`
- HLS-only feeds: DE, MD, MO (plus HLS where a state publishes it)

## Disclaimer
As-is DOT feed; not affiliated with any state agency.
