import fs from "fs";
import path from "path";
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

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "pings.json");

function seedPings(): Ping[] {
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

function normalizePing(raw: Partial<Ping> & { id?: string }): Ping | null {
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

function ensureStore(): Ping[] {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const seeds = seedPings();
    fs.writeFileSync(DATA_FILE, JSON.stringify(seeds, null, 2), "utf8");
    return seeds;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeds = seedPings();
      fs.writeFileSync(DATA_FILE, JSON.stringify(seeds, null, 2), "utf8");
      return seeds;
    }
    const normalized = parsed
      .map((item) => normalizePing(item as Partial<Ping>))
      .filter((item): item is Ping => item != null);
    if (normalized.length === 0) {
      const seeds = seedPings();
      fs.writeFileSync(DATA_FILE, JSON.stringify(seeds, null, 2), "utf8");
      return seeds;
    }
    return normalized;
  } catch {
    const seeds = seedPings();
    fs.writeFileSync(DATA_FILE, JSON.stringify(seeds, null, 2), "utf8");
    return seeds;
  }
}

function writeAll(pings: Ping[]): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(pings, null, 2), "utf8");
}

function prune(pings: Ping[]): Ping[] {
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
    archivePings(expired);
    for (const ping of expired) {
      if (ping.reporterId && (ping.confirmations || 0) === 0) {
        applyTrustDelta(ping.reporterId, TRUST_DELTA_NO_CONFIRM, "unconfirmed");
      }
    }
  }
  return kept;
}

function loadActivePings(): Ping[] {
  let pings = ensureStore();
  const before = pings.length;
  pings = prune(pings);
  if (pings.length !== before) writeAll(pings);

  return pings
    .filter((p) => p.flags < MAX_FLAGS_BEFORE_HIDE)
    .sort(
      (a, b) =>
        new Date(pingFreshnessAt(b)).getTime() -
        new Date(pingFreshnessAt(a)).getTime()
    );
}

/** All currently visible pings (not expired, not hidden by flags or gone votes). */
export function getActivePings(): Ping[] {
  return loadActivePings().map(toPublicPing);
}

/**
 * Live pings still on disk after expiry prune, including flagged/hidden ones.
 * Used for honest report counts; demo seeds stay marked.
 */
export function getStoredPingsForStats(): Ping[] {
  let pings = ensureStore();
  const before = pings.length;
  pings = prune(pings);
  if (pings.length !== before) writeAll(pings);
  return pings;
}

export function createPing(input: {
  lat: number;
  lng: number;
  type: PingType;
  note?: string;
  anonymous?: boolean;
  reporterId?: string;
}): Ping {
  const pings = prune(ensureStore());
  const reporterId = input.reporterId;
  const trustTier: TrustTier = reporterId
    ? getReporterTier(reporterId)
    : "neutral";
  if (reporterId) recordReporterPing(reporterId);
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
  writeAll(pings);
  return toPublicPing(ping);
}

export function flagPing(
  id: string
): { ok: boolean; flags?: number; error?: string } {
  const pings = prune(ensureStore());
  const idx = pings.findIndex((p) => p.id === id);
  if (idx === -1) return { ok: false, error: "not_found" };
  pings[idx] = { ...pings[idx], flags: pings[idx].flags + 1 };
  if (pings[idx].reporterId) {
    applyTrustDelta(pings[idx].reporterId, TRUST_DELTA_FLAG, "flags");
  }
  writeAll(pings);
  return { ok: true, flags: pings[idx].flags };
}

export function voteOnPing(
  id: string,
  vote: PingVote,
  voterId: string
): {
  ok: boolean;
  error?: string;
  duplicate?: boolean;
  cleared?: boolean;
  confirmations?: number;
  goneVotes?: number;
  freshAt?: string;
} {
  const pings = prune(ensureStore());
  const idx = pings.findIndex((p) => p.id === id);
  if (idx === -1) return { ok: false, error: "not_found" };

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
        applyTrustDelta(ping.reporterId, TRUST_DELTA_STILL, "confirms");
      }
    } else {
      goneIds.push(voterId);
      ping.goneVotes += 1;
      if (!ownPing) {
        applyTrustDelta(ping.reporterId, TRUST_DELTA_GONE, "gone");
      }
    }
  }

  ping.voteIds = {
    still: stillIds.slice(-MAX_VOTE_IDS),
    gone: goneIds.slice(-MAX_VOTE_IDS),
  };

  const cleared = ping.goneVotes >= MAX_GONE_VOTES;
  if (cleared) {
    archivePings([ping]);
    pings.splice(idx, 1);
  } else {
    pings[idx] = ping;
  }
  writeAll(pings);

  return {
    ok: true,
    duplicate: already,
    cleared,
    confirmations: ping.confirmations,
    goneVotes: ping.goneVotes,
    freshAt: ping.freshAt,
  };
}
