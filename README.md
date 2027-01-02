# TrooperPing

Crowdsourced live highway **state-trooper / LEO** sightings for US drivers.

Mobile-first map (MapLibre). Routing uses Mapbox live traffic when `MAPBOX_ACCESS_TOKEN` is set on the server, and falls back to public OSRM. Place search prefers Mapbox Geocoding v6, then ArcGIS → Nominatim → Photon. Optional 3D buildings and free AWS Terrain Tiles are available from the 2D/3D control. Street-level photos use Mapillary when `MAPILLARY_ACCESS_TOKEN` is set.

**Lite (Free)** includes the full interactive map, live-traffic navigation and alternate routes, lane guidance, offline route hold, place search, recent destinations, compass, speedometer, posted speed limits with over-limit warnings, local weather, in-app live DOT cameras, fixed speed/red-light cameras from OpenStreetMap, route road alerts, a stopped-only local news card, dropping pings, and delayed trooper pins that are at least 15 minutes old. **TrooperPing Pro** — **$5.99/mo** — unlocks live trooper pin locations, exact nearby distances, automatic proximity alerts, and trooper-on-route warnings.

## Features (MVP)

- GPS locate + **Report Trooper Ping** for Lite and Pro (rate-limited)
- Report type: **moving** | **parked/posted**, optional note, anonymous
- Nearby pings API with soft fade (~45 min) and hard expire (~2 hr)
- Stripe Checkout subscription trials (card required) + Customer Portal + webhook sync
- Lite: full map/cameras/reporting; `GET /api/pings` returns real pins that are 15+ minutes old (`delayed: true`). Live pins stay Pro-only. Demo seed pings are never shown in production.
- Pro: live trooper pins, nearby list, and flagging
- Basic per-IP rate limits + flag endpoint (subscribers)
- Short Terms / disclaimer
- PWA manifest basics
- 3D map: fill-extrusion buildings from zoom 15, pitch ~60°, two-finger tilt/rotate, max pitch 70°
- Terrain from free AWS Open Data Terrarium DEM tiles, exaggeration 1.2 in 3D only; terrain is off during turn-by-turn
- Mapillary street-level photos on place cards and road long-press when the server token is set
- Lane guidance on Lite: teal lane strip as a maneuver approaches (~1 mi highway / ~0.2 mi surface), plus spoken cues such as “use the right two lanes”
- Offline hold on Lite: service worker app shell, IndexedDB trip/steps/lanes/speed limits/pings/alerts, and OpenFreeMap corridor tiles within that provider’s download caps. Esri satellite tiles stay on the normal browser HTTP cache

## Tech

- Next.js 14 App Router + TypeScript + Tailwind
- Stripe (`stripe` npm) for Checkout + Billing Portal
- Postgres stores (`DATABASE_URL`) for pings, subscribers, growth, trust, heatmap history, presence, trials, phone claims, and Mapbox quota
- httpOnly signed session cookie after successful Checkout

### API

| Method | Path | Notes |
|--------|------|--------|
| `GET` | `/api/pings?lat=&lng=&radiusKm=` | Pro: full nearby feed + coordinates. Lite: delayed pins (`delayed: true`) that are at least 15 minutes old, plus honest `activeCount` / `nearbyCount`. Demo seeds are excluded in production. |
| `POST` | `/api/pings` | Create ping — open to Lite and Pro (rate-limited) |
| `POST` | `/api/pings/[id]/flag` | Flag — **requires subscription** |
| `POST` | `/api/checkout` | Create Stripe Checkout Session (`mode: subscription`, card-required trial) |
| `POST` | `/api/checkout/complete` | Exchange `session_id` → set session cookie; enforce one trial per card/email |
| `POST` | `/api/stripe/webhook` | `checkout.session.completed`, `customer.subscription.created/updated/deleted` |
| `POST` | `/api/phone/send` | Send SMS one-time code when Twilio Verify is configured |
| `POST` | `/api/phone/verify` | Verify SMS code; unlock a pending invite reward |
| `GET` | `/api/heatmap?filter=&tz=` | Aggregated hotspot cells. Lite: coarse/blurred. Pro (Stripe or unexpired grant): full detail. Filters: `now`, `weekday_nights`, `weekends`, `all`. Demo history is excluded. |
| `GET` | `/api/enforcement-cameras?minLat=&maxLat=&minLng=&maxLng=` | Fixed speed, red-light, and school-zone cameras from OpenStreetMap / Overpass. Cached ≥24h. Attribution: © OpenStreetMap contributors. Not counted as trooper reports. |
| `GET` | `/api/me` | `{ subscribed: boolean, trustedReporter?: boolean, … }` including complimentary grant + invite code |
| `POST` | `/api/presence` | Coarse heartbeat (`lat`/`lng` rounded to ~1 km) keyed by the `tp_device` cookie. Active = seen in the last 15 min. |
| `GET` | `/api/stats?lat=&lng=` | `{ activeNearby, reportsLast7Days, cameraStates }` from real presence + ping data. Cached ~30s. |
| `POST` | `/api/growth/ref` | Persist first-touch invite `ref` for a new visitor |
| `GET` | `/api/navigation/route?fromLat=&fromLng=&toLat=&toLng=` | Free driving routes. Mapbox `driving-traffic` when the server token is set and under the monthly cap; otherwise public OSRM. Mapbox responses include per-segment posted limits from `annotations=maxspeed` and lane data from banner instructions / intersection lanes. `{ routes, provider, trafficAware }` |
| `GET` | `/api/navigation/status` | `{ provider, trafficAware, mapboxConfigured, month, used, cap, remaining }` — no secrets. |
| `GET` | `/api/navigation/speed-limit?lat=&lng=` | Free OSM posted limit for idle driving. Overpass lookup, ~50 m / 24h cache, 1 request / 10s / client. `{ mph }` or `{ mph: null }` when unknown. |
| `GET` | `/api/places/search?q=&lat=&lng=` | Place search: Mapbox Geocoding v6, then ArcGIS → Nominatim → Photon. `{ results: [...] }` |
| `GET` | `/api/places/reverse?lat=&lng=` | Pin-drop road label. Mapbox reverse first, then Nominatim, then ArcGIS. |
| `GET` | `/api/weather?lat=&lng=` | Free local weather from the US National Weather Service. Hourly temp/condition, next 6 hours, and active alerts. Cached ~2 km / 10 min. Outside US coverage: `{ available: false }`. |
| `GET` | `/api/road-alerts?lat=&lng=&destLat=&destLng=&route=` | Nearby and route-corridor road incidents plus NWS severe weather. Cached ~5 min. Lite and Pro. |
| `GET` | `/api/local-news?lat=&lng=&destLat=&destLng=` | Up to 5 Google News RSS headlines for the current area and optional destination. Falls back from city to county, a nearby city over ~50k within about 100 miles, the state, then national US news. Each section is labeled. Obituaries, funeral notices, press releases, and job-listing spam are dropped. Cached 16 min. |
| `GET` | `/api/health` | Health check for `/api/road-alerts` and `/api/local-news`. Always probes Memphis `35.15,-90.05`. `ok` is true when those providers respond, even if there are 0 nearby alerts. |
| `GET` | `/api/streetview?lat=&lng=` | Nearby Mapillary photos. `{ available, images }`. Missing token or no imagery: `{ available: false, images: [] }`. Token stays on the server. |
| `GET` | `/api/map-config` | `{ mapillaryEnabled, mapillaryAccessToken }` for coverage tiles. Token is `null` when unset. |
| `POST` | `/api/billing-portal` | Stripe Customer Portal session |

## Environment

Copy `.env.example` → `.env.local` and fill in:

```bash
STRIPE_SECRET_KEY=sk_test_...
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_ID=price_...          # or create via npm run stripe:setup
NEXT_PUBLIC_APP_URL=http://localhost:3000
SESSION_SECRET=long-random-string
MAPBOX_ACCESS_TOKEN=          # server-only; never NEXT_PUBLIC_
MAPBOX_MONTHLY_CAP=95000      # hard UTC-month cap for Directions + Geocoding
MAPILLARY_ACCESS_TOKEN=       # optional; street-level photos + coverage tiles
DATABASE_URL=                 # Postgres; Neon pooled URL in production
TWILIO_ACCOUNT_SID=           # optional; phone-verified invite rewards
TWILIO_AUTH_TOKEN=
TWILIO_VERIFY_SERVICE_SID=
PHONE_HASH_SALT=              # optional; falls back to SESSION_SECRET
```

`MAPILLARY_ACCESS_TOKEN` is a Mapillary client token from [Mapillary developers](https://www.mapillary.com/dashboard/developers). Keep it server-side (`MAPILLARY_ACCESS_TOKEN`, never `NEXT_PUBLIC_*`). `/api/streetview` uses it for Graph API v4 image search. `/api/map-config` returns the same token to the browser only so coverage vector tiles can load; leave the variable unset to hide all Mapillary UI. Imagery is © Mapillary contributors, CC BY-SA. Elevation uses AWS Terrain Tiles (Terrarium) with attribution kept in the collapsed map credits.

`npm run build` succeeds **without** Stripe keys. Checkout / portal return a clear `503 stripe_not_configured` until keys are set.

### Browser setup

For a one-time setup without putting keys in chat, open **`/setup-stripe`** while the app is running.
Paste Stripe **Test mode** keys only. The form saves them to `.env.local` and best-effort creates the
TrooperPing Pro $5.99/month price. Restart `npm run start` afterward so the server loads the new
environment values; a rebuild is not required for the API route.

## Stripe test-mode setup

1. Create a [Stripe account](https://dashboard.stripe.com/register) and switch to **Test mode**.
2. Copy **Secret** and **Publishable** keys from [API keys](https://dashboard.stripe.com/test/apikeys) into `.env.local`.
3. Create the product + price:

   ```bash
   export STRIPE_SECRET_KEY=sk_test_...
   npm run stripe:setup
   ```

   Paste the printed `STRIPE_PRICE_ID=price_…` into `.env.local`.

4. Forward webhooks with the [Stripe CLI](https://stripe.com/docs/stripe-cli):

   ```bash
   stripe listen --forward-to localhost:3000/api/stripe/webhook
   ```

   Copy the printed `whsec_…` into `STRIPE_WEBHOOK_SECRET`.

5. Start the app:

   ```bash
   npm run build && npm run start
   # or: npm run dev
   ```

6. Open [http://localhost:3000](http://localhost:3000), tap **Subscribe — $5.99/mo**, and pay with a test card:

   | Field | Value |
   |-------|--------|
   | Card | `4242 4242 4242 4242` |
   | Expiry | Any future date |
   | CVC | Any 3 digits |
   | ZIP | Any |

   More cards: [Stripe testing docs](https://stripe.com/docs/testing).

7. After redirect, `/api/me` should show `subscribed: true`. Use **Manage billing** for the Customer Portal (enable in Stripe Dashboard → Settings → Billing → Customer portal).

## Run locally

```bash
cd trooper-ping
npm install
npm run build
npm run start
```

Dev mode:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Road alerts and local news

Lite includes glanceable road alerts while driving and a **Local news** card when stopped. Alerts never scroll. One short banner shows at a time, auto-dismisses, and the same incident is not repeated. Voice readout uses `speechSynthesis` and stays muted until the driver turns it on.

Free public sources (no paid keys):

- **Tennessee:** TDOT SmartWay OpenData (`RoadwayIncidents`, `RoadwayOperations`, `RoadwayWeather`, `RoadwaySevereImpact`)
- **Mississippi:** MDOT Traffic WZDx work zones at `api.mdottraffic.com`. The public incident list is used when `mdottraffic.com` answers.
- **Arkansas:** IDriveArkansas public GeoJSON for closures, lane closures, construction, and border incidents. Credit: Courtesy of the Arkansas Department of Transportation.
- **Alabama:** ALGO Traffic `TrafficEvents`
- **Maryland:** CHART event export
- **Indiana / Kansas / Nebraska:** public 511 GraphQL event layers
- **Work zones:** keyless WZDx feeds for FL, GA, MO, WA, IA, KY, WI, ID, MN, AZ, OK, MD, LA, DE, ND, SD, NJ, IN, KS, and New England Compass (ME/NH/VT)
- **Weather:** existing NWS active alerts, filtered to the driver and route corridor
- **News:** Google News RSS search by city, with county / nearby-city / state / national fallback so the card is not empty. Obituaries, funeral homes, press releases, and job-listing spam are removed. USPS ZIP city names such as Leuppx are cleaned to the town name (Leupp).

IBI 511 incident APIs that need a free developer key (`GA_511_API_KEY`, `FL_511_API_KEY`, and the other `*_511_API_KEY` vars) stay off until the key is set. Add another state by appending to `ROAD_ALERT_PROVIDERS` in `src/lib/roadAlertProviders.ts`.

## Data

Persistent app data lives in Postgres (`DATABASE_URL`):

- Pings, ping history (anonymized heatmap), reporter trust
- Subscribers (Stripe customer id / email)
- Growth / leftover complimentary Pro (device users, invite codes, time-limited grants)
- Trial abuse records (card fingerprints + emails that already used a trial)
- Phone invite claims (salted phone hashes, one invite count per number)
- Presence heartbeats (device id + coarse location, pruned after 15 min)
- Mapbox monthly usage

On boot, if legacy JSON files are still on disk, they are imported and verified before the server accepts traffic. See [docs/NEON_CUTOVER.md](docs/NEON_CUTOVER.md). After cutover the Render disk is unused.

## Trials, invites, and required settings

Lite stays free with no login. New Pro access is a Stripe Checkout trial: a card is required, the first 100 reporters get 30 days, everyone else gets 7, then Pro bills **$5.99/mo** unless canceled. Cancel anytime. Existing Stripe subscribers and unexpired cookie grants keep Pro until they expire.

**Env vars**

| Variable | Required | Purpose |
|----------|----------|---------|
| `STRIPE_SECRET_KEY` | yes for checkout | Stripe API |
| `STRIPE_PRICE_ID` | yes for checkout | Live price `price_1UHQsqFnXXIYS3f4o1WkhRoW` ($5.99/mo) |
| `STRIPE_WEBHOOK_SECRET` | yes for webhook sync | Signing secret for `/api/stripe/webhook` |
| `NEXT_PUBLIC_APP_URL` | yes | Checkout success/cancel URLs |
| `SESSION_SECRET` | yes | Signed session cookie; also salts phone hashes if `PHONE_HASH_SALT` is unset |
| `DATABASE_URL` | yes at runtime | Neon pooled Postgres URL |
| `PHONE_HASH_SALT` | optional | Dedicated salt for stored phone hashes |
| `TWILIO_ACCOUNT_SID` | optional | Enables SMS phone verification |
| `TWILIO_AUTH_TOKEN` | optional | Twilio auth |
| `TWILIO_VERIFY_SERVICE_SID` | optional | Twilio Verify service |

If any Twilio Verify key is missing, the phone step is hidden and invite rewards stay pending (not granted) until verification is available.

**Stripe webhook events** (Dashboard → Developers → Webhooks → endpoint `https://trooperping.com/api/stripe/webhook`):

- `checkout.session.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`

Enable the Customer Portal under Settings → Billing → Customer portal so trial users can cancel anytime.

Do **not** commit real Stripe secrets, `DATABASE_URL`, or `.env.local`.

## Future: App Store / Capacitor

This web MVP can be wrapped for iOS/Android later with [Capacitor](https://capacitorjs.com/).

## Deploy notes

- Persistent stores are in Postgres. Rate limits remain in-memory per instance.
- Use a Neon **pooled** `DATABASE_URL`. Do not add a database health-check poll.
- Repo: https://github.com/iamstarr337-ops/trooper-ping

## Disclaimer

User-generated content. Obey laws. No unsafe driving. Not affiliated with any LEO agency.

## Deploy on Render (Free)

1. Push this repo to GitHub.
2. Go to https://dashboard.render.com → New → Blueprint / Web Service.
3. Connect `iamstarr337-ops/trooper-ping`.
4. Runtime: Node. Build: `npm install && npm run build`. Start: `npm run start`.
5. Plan: **Free**.
6. Set env vars (from your local `.env.local` — Test mode OK for now):
   - `STRIPE_SECRET_KEY`
   - `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
   - `STRIPE_PRICE_ID`
   - `NEXT_PUBLIC_APP_URL` = your Render URL (e.g. `https://trooper-ping.onrender.com`)
   - `SESSION_SECRET` = long random string
   - `STRIPE_WEBHOOK_SECRET` (optional until you add a webhook endpoint in Stripe)
   - `MAPBOX_ACCESS_TOKEN` (optional, server-only; enables live traffic + Geocoding v6)
   - `MAPBOX_MONTHLY_CAP` (optional, default `95000`)
   - `MAPILLARY_ACCESS_TOKEN` (optional, server-only; enables street-level photos and coverage tiles)
   - `DATABASE_URL` (required at runtime; Neon pooled connection string)
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` (optional; enables phone-verified invite rewards)
   - `PHONE_HASH_SALT` (optional)
7. Deploy. First load after idle may take ~1 minute (free tier sleep).

Cutover from the Render disk is documented in [docs/NEON_CUTOVER.md](docs/NEON_CUTOVER.md). Keep the disk mounted for the first deploy so existing JSON can be imported. Do not commit `DATABASE_URL`.
