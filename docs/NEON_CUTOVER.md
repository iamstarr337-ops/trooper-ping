# Neon Postgres cutover

TrooperPing persistent data now lives in Postgres (`DATABASE_URL`). The Render disk at `/opt/render/project/src/data` is only a **source for the first import**. After cutover the app does not read or write that disk.

Do **not** delete the disk or change production until this checklist is done.

## What moved

| Former disk file | Postgres `app_store.key` | Contents |
|---|---|---|
| `data/pings.json` | `pings` | Live pings, votes, reporter ids |
| `data/ping-history.json` | `ping-history` | Anonymized heatmap history |
| `data/trust.json` | `trust` | Reporter trust scores |
| `data/subscribers.json` | `subscribers` | Stripe customers, emails, status |
| `data/growth.json` | `growth` | Device users, invite codes, grants, invite rewards |
| `data/presence.json` | `presence` | Coarse heartbeats |
| `data/mapbox-usage.json` | `mapbox-usage` | Monthly Mapbox counter |
| `data/trials.json` | `trials` | Trial card fingerprints, emails, consumed checkouts |
| `data/phones.json` | `phones` | Salted phone hashes for one-invite-per-number |
| any other `data/*.json` | `disk-extra:<filename>` | Copied as-is so nothing is left behind |

Device cookies (`tp_device`, `tp_ref`, `tp_reporter`) and the signed session cookie (`tp_session`) are unchanged. Lite stays login-free.

If Postgres is down or `DATABASE_URL` is missing, API reads/writes fail. The app does **not** fall back to empty JSON or skip writes.

## Create the Neon database (you do this)

1. Create a **Free** Neon project. Prefer the same region as the Render service if Neon offers it.
2. In Neon Console → **Connect**, turn **Connection pooling** on.
3. Copy the pooled URL. The hostname must contain `-pooler`, for example:

   `postgresql://USER:PASSWORD@ep-example-pooler.REGION.aws.neon.tech/neondb?sslmode=require`

4. Do not put this URL in git, chat logs, or client-side env vars.

Neon Free notes this app is built around:

- Use the **pooled** URL (`-pooler`).
- The app pool is small (`max: 8`) and idle clients close after 10s so compute can scale to zero after ~5 minutes of inactivity.
- There is no database heartbeat or health-check query. Render still health-checks `/`.
- Free compute is 100 CU-hours / project / month and 1 GB storage. This dataset is JSON documents and should stay well under 1 GB.

## First deploy (disk still mounted)

Keep the existing Render disk attached. The first boot of this change must still see the JSON files.

1. On Render service `srv-danah7jm8hqs73alkfa0`, add env var `DATABASE_URL` = the Neon **pooled** URL. Do not remove the disk yet.
2. Confirm the start command is still `npm run start` (this now runs `scripts/boot.ts`, which migrates and verifies **before** `next start`). Do not switch production to raw `next start`.
3. Deploy this revision.
4. Watch the deploy logs. You need a line like:

   `[db] ready { dataDir: '/opt/render/project/src/data', imported: true, ... stores: [ { store: 'subscribers', disk: N, database: N, missing: 0 }, ... ] }`

   Startup **exits non-zero** if any known disk file is corrupt or if verification finds missing records. Render will keep the previous instance in that case only if the new instance never becomes healthy.

5. Confirm the service is live at `https://trooperping.com`.

### Verify the migration

From the logs, every store that existed on disk must show `missing: 0`. Then check the live app:

1. **Lite, login-free:** open the map in a private window. You should get a map and nearby counts without signing in. `GET /api/pings?lat=30.27&lng=-97.74` should return `gated: true` for Lite, not a 500.
2. **Device cookie:** reload. Application → Cookies should still show `tp_device`. `/api/me` should return the **same** `inviteCode` as before the deploy for that browser.
3. **Invite rewards / grants:** a device that already had complimentary Pro should still show `grantActive: true` and the same `grantExpiresAt` (unless it expired on its own).
4. **Subscriptions:** a browser with an existing `tp_session` cookie should still get Pro from `/api/me` (`stripeSubscribed: true` if the Stripe sub is active). `/api/pings` should return coordinates for that session.
5. **Presence / stats:** `POST /api/presence` then `GET /api/stats?lat=&lng=` should succeed.
6. **Heatmap:** `GET /api/heatmap?filter=all` should return cells.

Optional SQL (Neon SQL editor), using the pooled or direct URL:

```sql
SELECT key, jsonb_typeof(value) AS type, updated_at
FROM app_store
ORDER BY key;

SELECT id, applied_at, details
FROM app_migrations
ORDER BY applied_at;

-- growth users / invite codes
SELECT jsonb_object_keys(value->'users') FROM app_store WHERE key = 'growth';

-- paying customers (email: keys are secondary indexes)
SELECT key FROM app_store, jsonb_object_keys(value) AS key
WHERE app_store.key = 'subscribers' AND key NOT LIKE 'email:%';
```

Compare those counts to the deploy log `stores` array.

### Catch-up restart (recommended)

Render rolling deploys can overlap the old disk-backed instance and the new Postgres instance.

1. After the new deploy is the only live instance, **restart** the service once (disk still mounted).
2. Logs should show `alreadyApplied: true` and `catchUp: true`.
3. Catch-up inserts disk records that Postgres does not already have, and merges newer subscriber/trust/growth/presence/mapbox fields. It does **not** replace newer Postgres rows with older disk rows.

## Remaining rolling-deploy risk

This is as safe as a disk → database cutover can be without a maintenance window:

- Two new instances serialize import with `pg_advisory_xact_lock`.
- Import is idempotent. A crash before the `disk_json_v1` marker causes the next boot to import again from disk.
- After the marker exists, Postgres is the source of truth.

**Remaining risk:** while the old instance is still serving, it writes **only to the disk**. The new instance writes **only to Postgres**. A ping, vote, checkout, invite attribution, or grant that lands on the **old** instance after the new instance copied the files may be missing from Postgres until catch-up. Catch-up recovers new subscriber/growth/trust rows and live pings created after the migration timestamp. It will **not** resurrect live pings that expired, and it will **not** replay vote/flag increments that happened only on the old instance.

To shrink that window: deploy at a quiet time, wait until the old instance is gone, then restart once for catch-up **before** removing the disk.

## Remove the disk (after you approve)

Only after the checks above pass:

1. Confirm a restart with the disk still mounted still reports `missing: 0` (or only expected ping/presence catch-up drift).
2. In Render, remove the persistent disk from the web service.
3. Redeploy or restart. Logs should show `dataDir: null` (no JSON stores found) and the app must keep serving from Postgres.
4. Repeat the Lite / cookie / invite / subscription checks.
5. Leave `DATABASE_URL` set. If it is removed, the process refuses to start.

The disk can be deleted after the diskless deploy is healthy. This repo change does not delete it.

## Local development

```bash
# local Postgres example
export DATABASE_URL=postgresql://trooper:trooper@127.0.0.1:5432/trooperping
npm run db:migrate
npm run dev
```

`npm run build` does not need `DATABASE_URL`. `npm run start` does.

If legacy JSON files are present under `./data` or `DATA_DIR`, boot imports them the same way production does.
