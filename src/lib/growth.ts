/**
 * App-side growth store: device users, invite codes, referrals, and
 * time-limited Pro grants. Stripe subscriptions stay in the subscribers store.
 */

import { randomBytes } from "crypto";
import { readDoc, withDocLock } from "./appStore";

export const EARLY_REPORTER_CAP = 100;
export const EARLY_REPORTER_DAYS = 30;
export const INVITE_REWARD_DAYS = 7;
export const GRANT_BANK_CAP_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

export type GrantKind = "early_reporter" | "invite_reward";

export interface GrantEvent {
  kind: GrantKind;
  days: number;
  grantedAt: string;
  fromDeviceId?: string;
}

export interface GrowthUser {
  deviceId: string;
  inviteCode: string;
  createdAt: string;
  firstPingAt?: string;
  referredBy?: string;
  referredByDeviceId?: string;
  customerId?: string;
  grantExpiresAt?: string;
  grants: GrantEvent[];
  earlyReporterGranted: boolean;
  referralRewarded: boolean;
}

interface GrowthFile {
  users: Record<string, GrowthUser>;
  inviteCodes: Record<string, string>;
  customerDevices: Record<string, string>;
  earlyReporterCount: number;
  earlyReporterDeviceIds: string[];
  earlyReporterCustomerIds: string[];
}

export interface GrowthPublicState {
  inviteCode: string;
  grantExpiresAt: string | null;
  grantActive: boolean;
  stripeCustomerLinked: boolean;
  earlyReporterRemaining: number;
  earlyReporterCap: number;
  firstPingAt: string | null;
}

export interface FirstPingResult {
  firstPing: boolean;
  earlyReporterGranted: boolean;
  inviteRewardGranted: boolean;
  grantExpiresAt: string | null;
  earlyReporterRemaining: number;
}

export function emptyGrowthFile(): GrowthFile {
  return {
    users: {},
    inviteCodes: {},
    customerDevices: {},
    earlyReporterCount: 0,
    earlyReporterDeviceIds: [],
    earlyReporterCustomerIds: [],
  };
}

function normalizeUser(raw: Partial<GrowthUser> | undefined): GrowthUser | null {
  if (!raw || typeof raw.deviceId !== "string" || typeof raw.inviteCode !== "string") {
    return null;
  }
  return {
    deviceId: raw.deviceId,
    inviteCode: raw.inviteCode,
    createdAt:
      typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    firstPingAt: typeof raw.firstPingAt === "string" ? raw.firstPingAt : undefined,
    referredBy: typeof raw.referredBy === "string" ? raw.referredBy : undefined,
    referredByDeviceId:
      typeof raw.referredByDeviceId === "string" ? raw.referredByDeviceId : undefined,
    customerId: typeof raw.customerId === "string" ? raw.customerId : undefined,
    grantExpiresAt:
      typeof raw.grantExpiresAt === "string" ? raw.grantExpiresAt : undefined,
    grants: Array.isArray(raw.grants)
      ? raw.grants.filter(
          (g): g is GrantEvent =>
            Boolean(g) &&
            (g.kind === "early_reporter" || g.kind === "invite_reward") &&
            Number.isFinite(g.days)
        )
      : [],
    earlyReporterGranted: raw.earlyReporterGranted === true,
    referralRewarded: raw.referralRewarded === true,
  };
}

export function parseGrowthFile(raw: unknown): GrowthFile {
  const parsed = (raw && typeof raw === "object" ? raw : {}) as Partial<GrowthFile>;
  const users: Record<string, GrowthUser> = {};
  if (parsed.users && typeof parsed.users === "object") {
    for (const [id, userRaw] of Object.entries(parsed.users)) {
      const user = normalizeUser(userRaw as Partial<GrowthUser>);
      if (user) users[id] = user;
    }
  }
  const inviteCodes: Record<string, string> = {};
  if (parsed.inviteCodes && typeof parsed.inviteCodes === "object") {
    for (const [code, deviceId] of Object.entries(parsed.inviteCodes)) {
      if (typeof deviceId === "string" && users[deviceId]) {
        inviteCodes[code.toUpperCase()] = deviceId;
      }
    }
  }
  for (const user of Object.values(users)) {
    inviteCodes[user.inviteCode.toUpperCase()] = user.deviceId;
  }
  const customerDevices: Record<string, string> = {};
  if (parsed.customerDevices && typeof parsed.customerDevices === "object") {
    for (const [customerId, deviceId] of Object.entries(parsed.customerDevices)) {
      if (typeof deviceId === "string" && users[deviceId]) {
        customerDevices[customerId] = deviceId;
      }
    }
  }
  const earlyReporterDeviceIds = Array.isArray(parsed.earlyReporterDeviceIds)
    ? parsed.earlyReporterDeviceIds.filter((id) => typeof id === "string")
    : [];
  const earlyReporterCustomerIds = Array.isArray(parsed.earlyReporterCustomerIds)
    ? parsed.earlyReporterCustomerIds.filter((id) => typeof id === "string")
    : [];
  const counted = Math.max(
    Number.isFinite(parsed.earlyReporterCount)
      ? Number(parsed.earlyReporterCount)
      : 0,
    earlyReporterDeviceIds.length
  );
  return {
    users,
    inviteCodes,
    customerDevices,
    earlyReporterCount: Math.min(EARLY_REPORTER_CAP, counted),
    earlyReporterDeviceIds,
    earlyReporterCustomerIds,
  };
}

function mintCode(existing: Record<string, string>): string {
  for (let i = 0; i < 20; i += 1) {
    const bytes = randomBytes(CODE_LENGTH);
    let code = "";
    for (let j = 0; j < CODE_LENGTH; j += 1) {
      code += CODE_ALPHABET[bytes[j] % CODE_ALPHABET.length];
    }
    if (!existing[code]) return code;
  }
  return randomBytes(6).toString("hex").toUpperCase();
}

export function normalizeInviteCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 6 || code.length > 16) return null;
  return code;
}

function grantExpiryMs(user: GrowthUser | null | undefined): number {
  if (!user?.grantExpiresAt) return 0;
  const ms = Date.parse(user.grantExpiresAt);
  return Number.isFinite(ms) ? ms : 0;
}

export function isGrantActive(
  expiresAt: string | null | undefined,
  now = Date.now()
): boolean {
  if (!expiresAt) return false;
  const ms = Date.parse(expiresAt);
  return Number.isFinite(ms) && ms > now;
}

function laterExpiry(a?: string, b?: string): string | undefined {
  const am = a ? Date.parse(a) : 0;
  const bm = b ? Date.parse(b) : 0;
  if (!Number.isFinite(am) && !Number.isFinite(bm)) return undefined;
  if ((Number.isFinite(bm) ? bm : 0) > (Number.isFinite(am) ? am : 0)) return b;
  return a;
}

function extendGrant(user: GrowthUser, days: number, now: number): number {
  const current = grantExpiryMs(user);
  const base = Math.max(current, now);
  const remaining = Math.max(0, base - now);
  const capMs = GRANT_BANK_CAP_DAYS * DAY_MS;
  if (remaining >= capMs) return 0;
  const next = Math.min(now + capMs, base + days * DAY_MS);
  user.grantExpiresAt = new Date(next).toISOString();
  return next - base;
}

function ensureUserInFile(data: GrowthFile, deviceId: string): GrowthUser {
  const existing = data.users[deviceId];
  if (existing) return existing;
  const inviteCode = mintCode(data.inviteCodes);
  const user: GrowthUser = {
    deviceId,
    inviteCode,
    createdAt: new Date().toISOString(),
    grants: [],
    earlyReporterGranted: false,
    referralRewarded: false,
  };
  data.users[deviceId] = user;
  data.inviteCodes[inviteCode] = deviceId;
  return user;
}

function grantExpiresAtFromFile(
  data: GrowthFile,
  opts: { deviceId?: string | null; customerId?: string | null }
): string | null {
  let expires: string | undefined;
  if (opts.deviceId && data.users[opts.deviceId]) {
    expires = laterExpiry(expires, data.users[opts.deviceId].grantExpiresAt);
  }
  if (opts.customerId) {
    const linked = data.customerDevices[opts.customerId];
    if (linked && data.users[linked]) {
      expires = laterExpiry(expires, data.users[linked].grantExpiresAt);
    }
    for (const user of Object.values(data.users)) {
      if (user.customerId === opts.customerId) {
        expires = laterExpiry(expires, user.grantExpiresAt);
      }
    }
  }
  return isGrantActive(expires) ? expires! : null;
}

async function readGrowth(): Promise<GrowthFile> {
  return parseGrowthFile(await readDoc("growth"));
}

async function withGrowth<T>(
  mutator: (data: GrowthFile) => { write: boolean; result: T }
): Promise<T> {
  return withDocLock<T>("growth", (current) => {
    const data = parseGrowthFile(current);
    const { write, result } = mutator(data);
    return { next: write ? data : current ?? data, result };
  });
}

export async function ensureGrowthUser(deviceId: string): Promise<GrowthUser> {
  return withGrowth((data) => {
    const before = data.users[deviceId];
    const user = ensureUserInFile(data, deviceId);
    return { write: !before, result: user };
  });
}

export async function getGrowthUser(deviceId: string): Promise<GrowthUser | null> {
  const data = await readGrowth();
  return data.users[deviceId] || null;
}

export async function getDeviceIdForCustomer(customerId: string): Promise<string | null> {
  const data = await readGrowth();
  return data.customerDevices[customerId] || null;
}

export async function linkCustomerToDevice(
  deviceId: string,
  customerId: string
): Promise<void> {
  if (!deviceId || !customerId) return;
  await withGrowth((data) => {
    const user = ensureUserInFile(data, deviceId);
    const previousDeviceId = data.customerDevices[customerId];
    if (previousDeviceId && previousDeviceId !== deviceId) {
      const previous = data.users[previousDeviceId];
      if (previous) {
        const merged = laterExpiry(user.grantExpiresAt, previous.grantExpiresAt);
        if (merged) user.grantExpiresAt = merged;
        if (previous.earlyReporterGranted) user.earlyReporterGranted = true;
      }
    }
    user.customerId = customerId;
    data.customerDevices[customerId] = deviceId;
    return { write: true, result: undefined };
  });
}

export async function activeGrantExpiresAt(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): Promise<string | null> {
  const data = await readGrowth();
  return grantExpiresAtFromFile(data, opts);
}

export async function hasActiveGrant(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): Promise<boolean> {
  return Boolean(await activeGrantExpiresAt(opts));
}

export async function earlyReporterRemaining(): Promise<number> {
  const data = await readGrowth();
  return Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount);
}

export async function publicGrowthState(deviceId: string): Promise<GrowthPublicState> {
  return withGrowth((data) => {
    const existed = Boolean(data.users[deviceId]);
    const user = ensureUserInFile(data, deviceId);
    const grantExpiresAt = grantExpiresAtFromFile(data, {
      deviceId,
      customerId: user.customerId,
    });
    return {
      write: !existed,
      result: {
        inviteCode: user.inviteCode,
        grantExpiresAt,
        grantActive: Boolean(grantExpiresAt),
        stripeCustomerLinked: Boolean(user.customerId),
        earlyReporterRemaining: Math.max(
          0,
          EARLY_REPORTER_CAP - data.earlyReporterCount
        ),
        earlyReporterCap: EARLY_REPORTER_CAP,
        firstPingAt: user.firstPingAt || null,
      },
    };
  });
}

/**
 * Persist first-touch referrer for a new visitor.
 * Existing reporters and already-attributed devices keep their original state.
 */
export async function persistReferrer(
  deviceId: string,
  rawCode: unknown
): Promise<{ ok: boolean; stored: boolean; reason?: string; code?: string }> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return { ok: false, stored: false, reason: "invalid_code" };

  return withGrowth<{ ok: boolean; stored: boolean; reason?: string; code?: string }>((data) => {
    const user = ensureUserInFile(data, deviceId);
    const inviterId = data.inviteCodes[code];
    if (!inviterId || !data.users[inviterId]) {
      return {
        write: true,
        result: { ok: false, stored: false, reason: "unknown_code" },
      };
    }
    if (inviterId === deviceId || user.inviteCode === code) {
      return {
        write: true,
        result: { ok: false, stored: false, reason: "self_referral" },
      };
    }
    if (user.customerId && data.users[inviterId].customerId === user.customerId) {
      return {
        write: true,
        result: { ok: false, stored: false, reason: "self_referral" },
      };
    }
    if (user.firstPingAt) {
      return {
        write: true,
        result: { ok: false, stored: false, reason: "not_new_visitor" },
      };
    }
    if (user.referredBy) {
      return {
        write: true,
        result: {
          ok: true,
          stored: false,
          reason: "already_attributed",
          code: user.referredBy,
        },
      };
    }

    user.referredBy = code;
    user.referredByDeviceId = inviterId;
    return { write: true, result: { ok: true, stored: true, code } };
  });
}

export async function recordFirstPing(
  deviceId: string,
  opts?: { customerId?: string | null; refCode?: string | null }
): Promise<FirstPingResult> {
  return withGrowth<FirstPingResult>((data) => {
    const user = ensureUserInFile(data, deviceId);
    if (opts?.customerId) {
      user.customerId = opts.customerId;
      data.customerDevices[opts.customerId] = deviceId;
    }

    const remainingBefore = Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount);

    if (user.firstPingAt) {
      return {
        write: true,
        result: {
          firstPing: false,
          earlyReporterGranted: false,
          inviteRewardGranted: false,
          grantExpiresAt: isGrantActive(user.grantExpiresAt) ? user.grantExpiresAt! : null,
          earlyReporterRemaining: remainingBefore,
        },
      };
    }

    const now = Date.now();
    user.firstPingAt = new Date(now).toISOString();

    if (!user.referredBy && opts?.refCode) {
      const code = normalizeInviteCode(opts.refCode);
      const inviterId = code ? data.inviteCodes[code] : undefined;
      if (
        code &&
        inviterId &&
        inviterId !== deviceId &&
        data.users[inviterId] &&
        data.users[inviterId].inviteCode !== user.inviteCode
      ) {
        user.referredBy = code;
        user.referredByDeviceId = inviterId;
      }
    }

    let earlyReporterGranted = false;
    const customerAlreadyGranted = Boolean(
      user.customerId && data.earlyReporterCustomerIds.includes(user.customerId)
    );
    const deviceAlreadyGranted = data.earlyReporterDeviceIds.includes(deviceId);
    if (
      !user.earlyReporterGranted &&
      !deviceAlreadyGranted &&
      !customerAlreadyGranted &&
      data.earlyReporterCount < EARLY_REPORTER_CAP
    ) {
      user.earlyReporterGranted = true;
      data.earlyReporterCount += 1;
      data.earlyReporterDeviceIds.push(deviceId);
      if (user.customerId) data.earlyReporterCustomerIds.push(user.customerId);
      const added = extendGrant(user, EARLY_REPORTER_DAYS, now);
      if (added > 0) {
        user.grants.push({
          kind: "early_reporter",
          days: EARLY_REPORTER_DAYS,
          grantedAt: user.firstPingAt,
        });
        earlyReporterGranted = true;
      }
    }

    let inviteRewardGranted = false;
    const inviterId = user.referredByDeviceId;
    const inviter = inviterId ? data.users[inviterId] : undefined;
    const selfReferral =
      !inviter ||
      inviter.deviceId === user.deviceId ||
      inviter.inviteCode === user.inviteCode ||
      Boolean(user.customerId && inviter.customerId && user.customerId === inviter.customerId);

    if (!user.referralRewarded && inviter && !selfReferral) {
      const added = extendGrant(inviter, INVITE_REWARD_DAYS, now);
      user.referralRewarded = true;
      if (added > 0) {
        inviter.grants.push({
          kind: "invite_reward",
          days: INVITE_REWARD_DAYS,
          grantedAt: user.firstPingAt,
          fromDeviceId: deviceId,
        });
        inviteRewardGranted = true;
      }
    } else if (selfReferral) {
      user.referralRewarded = true;
    }

    return {
      write: true,
      result: {
        firstPing: true,
        earlyReporterGranted,
        inviteRewardGranted,
        grantExpiresAt: isGrantActive(user.grantExpiresAt) ? user.grantExpiresAt! : null,
        earlyReporterRemaining: Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount),
      },
    };
  });
}
