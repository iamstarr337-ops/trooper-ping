import { v4 as uuidv4 } from "uuid";
import {
  MAX_FLAGS_BEFORE_HIDE,
  MAX_GONE_VOTES,
  MAX_VOTE_IDS,
  Ping,
  PingType,
  PingVote,
  isPingType,
  pingFreshnessAt,
} from "./types";
import { archivePings } from "./pingHistory";
import {
  TRUST_DELTA_FLAG,
  TRUST_DELTA_GONE,
  TRUST_DELTA_NO_CONFIRM,
  TRUST_DELTA_STILL,
  isPingHardExpired,
  isTrustTier,
  pingAlertReady,
  type TrustTier,
} from "./trustPolicy";
import { applyTrustDelta, getReporterTier, recordReporterPing } from "./trustStore";
import { voterOwnsPing } from "./reporter";
import { readDocUnsafe, withDocLock, writeDocUnsafe } from "./appStore";
import { demoModeEnabled } from "./demoMode";
import { isDemoLivePing } from "./demoReports";
import { filterPublicLivePings } from "./pingAccess";

export function seedPings(): Ping[] {
  const now = Date.now();
  const mk = (
    lat: number,
    lng: number,
    type: PingType,
    ageMin: number,
    note?: string
  ): Ping => ({
    id: uuidv4(),
    lat,
    lng,
    type,
    note,
    createdAt: new Date(now - ageMin * 60_000).toISOString(),
    flags: 0,
    confirmations: 0,
    goneVotes: 0,
    anonymous: true,
    demo: true,
  });

  return [
    mk(30.2849, -97.7341, "moving", 5, "I-35 N near campus"),
    mk(30.2505, -97.7472, "parked", 12, "Radar on South Congress"),
    mk(30.3072, -97.7559, "moving", 22),
    mk(30.229, -97.796, "parked", 35, "Posted MoPac"),
    mk(30.3184, -97.7048, "speed_check", 6, "SH 130 speed check"),
    mk(30.398, -97.727, "moving", 8, "183 corridor"),
    mk(30.265, -97.69, "parked", 40),
  ];
}

export function normalizePing(raw: Partial<Ping> & { id?: string }): Ping | null {
  if (!raw || typeof raw.id !== "string") return null;
  if (!Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) return null;
  const type: PingType = isPingType(raw.type) ? raw.type : "parked";
  const createdAt =
    typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString();
  const freshAt =
    typeof raw.freshAt === "string" && raw.freshAt ? raw.freshAt : undefined;
  return {
    id: raw.id,
    lat: raw.lat as number,
    lng: raw.lng as number,
    type,
    note: typeof raw.note === "string" ? raw.note : undefined,
    createdAt,
    freshAt,
    flags: Number.isFinite(raw.flags) ? Number(raw.flags) : 0,
    confirmations: Number.isFinite(raw.confirmations)
      ? Number(raw.confirmations)
      : 0,
    goneVotes: Number.isFinite(raw.goneVotes) ? Number(raw.goneVotes) : 0,
    anonymous: raw.anonymous !== false,
    demo: raw.demo === true ? true : undefined,
    voteIds: {
      still: Array.isArray(raw.voteIds?.still)
        ? raw.voteIds!.still.filter((id) => typeof id === "string")
        : [],
      gone: Array.isArray(raw.voteIds?.gone)
        ? raw.voteIds!.gone.filter((id) => typeof id === "string")
        : [],
    },
    reporterId:
      typeof raw.reporterId === "string" && raw.reporterId
        ? raw.reporterId
        : undefined,
    trustTier: isTrustTier(raw.trustTier) ? raw.trustTier : "neutral",
  };
}

function normalizePingList(raw: unknown): Ping[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => normalizePing(item as Partial<Ping>))
    .filter((item): item is Ping => item != null);
}

/** Drop server-only voter ids before a ping leaves the store. */
export function toPublicPing(ping: Ping): Ping {
  const normalized = normalizePing(ping);
  if (!normalized) {
    return {
      id: ping.id,
      lat: ping.lat,
      lng: ping.lng,
      type: isPingType(ping.type) ? ping.type : "parked",
      createdAt: ping.createdAt,
      flags: 0,
      confirmations: 0,
      goneVotes: 0,
      anonymous: true,
    };
  }
  const publicPing = { ...normalized };
  delete publicPing.voteIds;
  delete publicPing.reporterId;
  delete publicPing.trustTier;
  delete publicPing.demo;
  publicPing.alertReady = pingAlertReady(normalized);
  return publicPing;
}

function withDemoSeedIfAllowed(list: Ping[]): Ping[] {
  if (list.length === 0 && demoModeEnabled()) return seedPings();
  return list;
}

/** Boot-only: seed demo pings when allowed and the store is missing or empty. */
export async function seedPingsIfEmpty(): Promise<void> {
  const current = await readDocUnsafe<unknown>("pings");
  const normalized = normalizePingList(current);
  if (normalized.length > 0) {
    if (!Array.isArray(current) || normalized.length !== current.length) {
      await writeDocUnsafe("pings", normalized);
    }
    return;
  }
  if (demoModeEnabled()) {
    await writeDocUnsafe("pings", seedPings());
    return;
  }
  if (!Array.isArray(current)) {
    await writeDocUnsafe("pings", []);
  }
}

/**
 * One-time, idempotent: drop demo seed pings from the live store.
 * Leaves ping-history alone. Safe to run on every boot.
 */
export async function cleanupDemoLivePings(): Promise<number> {
  if (demoModeEnabled()) return 0;
  // Boot-only unsafe read/write: withDocLock waits for ensureDatabaseReady,
  // which would deadlock if cleanup ran during boot.
  const current = await readDocUnsafe<unknown>("pings");
  const list = normalizePingList(current);
  const kept = list.filter((ping) => !isDemoLivePing(ping));
  const removed = list.length - kept.length;
  if (removed === 0 && Array.isArray(current)) return 0;
  await writeDocUnsafe("pings", kept);
  return removed;
}

async function prune(pings: Ping[]): Promise<Ping[]> {
  const now = Date.now();
  const kept: Ping[] = [];
  const expired: Ping[] = [];
  for (const ping of pings) {
    const gone = ping.goneVotes >= MAX_GONE_VOTES;
    const stale = isPingHardExpired(ping, now);
    if (gone || stale) expired.push(ping);
    else kept.push(ping);
  }
  if (expired.length > 0) {
    await archivePings(expired);
    for (const ping of expired) {
      if (ping.reporterId && (ping.confirmations || 0) === 0) {
        await applyTrustDelta(ping.reporterId, TRUST_DELTA_NO_CONFIRM, "unconfirmed");
      }
    }
  }
  return kept;
}

async function loadActivePings(): Promise<Ping[]> {
  const pings = await withDocLock("pings", async (current) => {
    let list = withDemoSeedIfAllowed(normalizePingList(current));
    const before = list.length;
    list = await prune(list);
    return {
      next: list.length !== before || !Array.isArray(current) ? list : list,
      result: list,
    };
  });

  return pings
    .filter((p) => p.flags < MAX_FLAGS_BEFORE_HIDE)
    .sort(
      (a, b) =>
        new Date(pingFreshnessAt(b)).getTime() -
        new Date(pingFreshnessAt(a)).getTime()
    );
}

/** All currently visible pings (not expired, not hidden by flags or gone votes). */
export async function getActivePings(): Promise<Ping[]> {
  return filterPublicLivePings(await loadActivePings()).map(toPublicPing);
}

/** Visible stored pings, including demo markers, after public demo filtering. */
export async function getVisibleStoredPings(): Promise<Ping[]> {
  return filterPublicLivePings(await loadActivePings());
}

/**
 * Live pings still stored after expiry prune, including flagged/hidden ones.
 * Used for honest report counts; demo seeds stay marked.
 */
export async function getStoredPingsForStats(): Promise<Ping[]> {
  return withDocLock("pings", async (current) => {
    let list = withDemoSeedIfAllowed(normalizePingList(current));
    list = await prune(list);
    return { next: list, result: list };
  });
}

export async function createPing(input: {
  lat: number;
  lng: number;
  type: PingType;
  note?: string;
  anonymous?: boolean;
  reporterId?: string;
}): Promise<Ping> {
  const reporterId = input.reporterId;
  const trustTier: TrustTier = reporterId
    ? await getReporterTier(reporterId)
    : "neutral";
  if (reporterId) await recordReporterPing(reporterId);

  return withDocLock("pings", async (current) => {
    let pings = withDemoSeedIfAllowed(normalizePingList(current));
    pings = await prune(pings);
    const ping: Ping = {
      id: uuidv4(),
      lat: input.lat,
      lng: input.lng,
      type: input.type,
      note: input.note,
      createdAt: new Date().toISOString(),
      flags: 0,
      confirmations: 0,
      goneVotes: 0,
      anonymous: input.anonymous !== false,
      voteIds: { still: [], gone: [] },
      reporterId,
      trustTier,
    };
    pings.push(ping);
    return { next: pings, result: toPublicPing(ping) };
  });
}

export async function flagPing(
  id: string
): Promise<{ ok: boolean; flags?: number; error?: string }> {
  return withDocLock<{ ok: boolean; flags?: number; error?: string }>("pings", async (current) => {
    let pings = withDemoSeedIfAllowed(normalizePingList(current));
    pings = await prune(pings);
    const idx = pings.findIndex((p) => p.id === id);
    if (idx === -1) return { next: pings, result: { ok: false, error: "not_found" } };
    pings[idx] = { ...pings[idx], flags: pings[idx].flags + 1 };
    if (pings[idx].reporterId) {
      await applyTrustDelta(pings[idx].reporterId, TRUST_DELTA_FLAG, "flags");
    }
    return { next: pings, result: { ok: true, flags: pings[idx].flags } };
  });
}

export async function voteOnPing(
  id: string,
  vote: PingVote,
  voterId: string
): Promise<{
  ok: boolean;
  error?: string;
  duplicate?: boolean;
  cleared?: boolean;
  confirmations?: number;
  goneVotes?: number;
  freshAt?: string;
}> {
  return withDocLock<{
    ok: boolean;
    error?: string;
    duplicate?: boolean;
    cleared?: boolean;
    confirmations?: number;
    goneVotes?: number;
    freshAt?: string;
  }>("pings", async (current) => {
    let pings = withDemoSeedIfAllowed(normalizePingList(current));
    pings = await prune(pings);
    const idx = pings.findIndex((p) => p.id === id);
    if (idx === -1) {
      return { next: pings, result: { ok: false, error: "not_found" } };
    }

    const ping = { ...pings[idx] };
    const stillIds = [...(ping.voteIds?.still || [])];
    const goneIds = [...(ping.voteIds?.gone || [])];
    const already =
      vote === "still" ? stillIds.includes(voterId) : goneIds.includes(voterId);
    const ownPing = voterOwnsPing(ping.reporterId, voterId);

    if (!already) {
      if (vote === "still") {
        stillIds.push(voterId);
        ping.confirmations += 1;
        ping.freshAt = new Date().toISOString();
        if (!ownPing) {
          await applyTrustDelta(ping.reporterId, TRUST_DELTA_STILL, "confirms");
        }
      } else {
        goneIds.push(voterId);
        ping.goneVotes += 1;
        if (!ownPing) {
          await applyTrustDelta(ping.reporterId, TRUST_DELTA_GONE, "gone");
        }
      }
    }

    ping.voteIds = {
      still: stillIds.slice(-MAX_VOTE_IDS),
      gone: goneIds.slice(-MAX_VOTE_IDS),
    };

    const cleared = ping.goneVotes >= MAX_GONE_VOTES;
    if (cleared) {
      await archivePings([ping]);
      pings.splice(idx, 1);
    } else {
      pings[idx] = ping;
    }

    return {
      next: pings,
      result: {
        ok: true,
        duplicate: already,
        cleared,
        confirmations: ping.confirmations,
        goneVotes: ping.goneVotes,
        freshAt: ping.freshAt,
      },
    };
  });
}
