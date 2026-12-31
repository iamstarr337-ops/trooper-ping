/**
 * App-side growth store: device users, invite codes, referrals, and
 * leftover time-limited Pro grants. New Pro trials go through Stripe.
 * Stripe subscriptions stay in the subscribers store.
 */

import { randomBytes } from "crypto";
import { readDoc, withDocLock } from "./appStore";

export const EARLY_REPORTER_CAP = 100;
export const EARLY_REPORTER_DAYS = 30;
export const INVITE_REWARD_DAYS = 7;
export const GRANT_BANK_CAP_DAYS = 90;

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
  phoneVerifiedAt?: string;
  phoneHash?: string;
  inviteRewardPending: boolean;
  pendingInviteDays: number;
  inviteRewardDaysGranted: number;
  trialClaimedAt?: string;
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
  phoneVerified: boolean;
  inviteRewardPending: boolean;
  pendingInviteDays: number;
  referred: boolean;
}

export interface FirstPingResult {
  firstPing: boolean;
  earlyReporterGranted: boolean;
  inviteRewardGranted: boolean;
  inviteRewardQueued: boolean;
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
    phoneVerifiedAt:
      typeof raw.phoneVerifiedAt === "string" ? raw.phoneVerifiedAt : undefined,
    phoneHash: typeof raw.phoneHash === "string" ? raw.phoneHash : undefined,
    inviteRewardPending: raw.inviteRewardPending === true,
    pendingInviteDays: Number.isFinite(raw.pendingInviteDays)
      ? Math.max(0, Math.min(GRANT_BANK_CAP_DAYS, Number(raw.pendingInviteDays)))
      : 0,
    inviteRewardDaysGranted: Number.isFinite(raw.inviteRewardDaysGranted)
      ? Math.max(0, Number(raw.inviteRewardDaysGranted))
      : 0,
    trialClaimedAt:
      typeof raw.trialClaimedAt === "string" ? raw.trialClaimedAt : undefined,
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
    inviteRewardPending: false,
    pendingInviteDays: 0,
    inviteRewardDaysGranted: 0,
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

export async function getDeviceIdForCustomer(
  customerId: string
): Promise<string | null> {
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
        phoneVerified: Boolean(user.phoneVerifiedAt),
        inviteRewardPending: user.inviteRewardPending,
        pendingInviteDays: user.pendingInviteDays || 0,
        referred: Boolean(user.referredByDeviceId),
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

  return withGrowth<{ ok: boolean; stored: boolean; reason?: string; code?: string }>(
    (data) => {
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
    }
  );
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
          inviteRewardQueued: user.inviteRewardPending,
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

    // Cookie-granted Pro is no longer issued on first ping. Existing grants
    // stay until they expire. Early-reporter slots are claimed at trial checkout.
    let inviteRewardQueued = false;
    const inviterId = user.referredByDeviceId;
    const inviter = inviterId ? data.users[inviterId] : undefined;
    const selfReferral =
      !inviter ||
      inviter.deviceId === user.deviceId ||
      inviter.inviteCode === user.inviteCode ||
      Boolean(user.customerId && inviter.customerId && user.customerId === inviter.customerId);

    if (!user.referralRewarded && inviter && !selfReferral) {
      user.inviteRewardPending = true;
      inviteRewardQueued = true;
    } else if (selfReferral) {
      user.referralRewarded = true;
      user.inviteRewardPending = false;
    }

    return {
      write: true,
      result: {
        firstPing: true,
        earlyReporterGranted: false,
        inviteRewardGranted: false,
        inviteRewardQueued,
        grantExpiresAt: isGrantActive(user.grantExpiresAt) ? user.grantExpiresAt! : null,
        earlyReporterRemaining: Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount),
      },
    };
  });
}

export async function markPhoneVerified(
  deviceId: string,
  phoneHash: string
): Promise<GrowthUser> {
  return withGrowth((data) => {
    const user = ensureUserInFile(data, deviceId);
    user.phoneVerifiedAt = user.phoneVerifiedAt || new Date().toISOString();
    user.phoneHash = phoneHash;
    return { write: true, result: user };
  });
}

export async function inviteeReadyForReward(deviceId: string): Promise<{
  ready: boolean;
  inviterId: string | null;
  user: GrowthUser | null;
}> {
  const data = await readGrowth();
  const user = data.users[deviceId] || null;
  if (!user) return { ready: false, inviterId: null, user: null };
  const inviterId = user.referredByDeviceId || null;
  const inviter = inviterId ? data.users[inviterId] : undefined;
  const selfReferral =
    !inviter ||
    inviter.deviceId === user.deviceId ||
    inviter.inviteCode === user.inviteCode ||
    Boolean(user.customerId && inviter.customerId && user.customerId === inviter.customerId);
  const ready = Boolean(
    user.firstPingAt &&
      user.phoneVerifiedAt &&
      !user.referralRewarded &&
      inviter &&
      !selfReferral
  );
  return { ready, inviterId: ready ? inviterId : null, user };
}

export async function markInviteRewardSettled(inviteeDeviceId: string): Promise<void> {
  await withGrowth((data) => {
    const user = data.users[inviteeDeviceId];
    if (!user) return { write: false, result: undefined };
    user.referralRewarded = true;
    user.inviteRewardPending = false;
    return { write: true, result: undefined };
  });
}

export async function addPendingInviteDays(
  deviceId: string,
  days: number
): Promise<number> {
  return withGrowth((data) => {
    const user = ensureUserInFile(data, deviceId);
    const used =
      (user.inviteRewardDaysGranted || 0) + (user.pendingInviteDays || 0);
    const remainingCap = Math.max(0, GRANT_BANK_CAP_DAYS - used);
    const add = Math.max(0, Math.min(days, remainingCap));
    user.pendingInviteDays = (user.pendingInviteDays || 0) + add;
    return { write: true, result: add };
  });
}

export async function consumePendingInviteDays(deviceId: string): Promise<number> {
  return withGrowth((data) => {
    const user = data.users[deviceId];
    if (!user) return { write: false, result: 0 };
    const days = user.pendingInviteDays || 0;
    user.pendingInviteDays = 0;
    user.inviteRewardDaysGranted = (user.inviteRewardDaysGranted || 0) + days;
    return { write: true, result: days };
  });
}

export async function consumePendingInviteDaysFor(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): Promise<number> {
  return withGrowth((data) => {
    const ids = new Set<string>();
    if (opts.deviceId && data.users[opts.deviceId]) ids.add(opts.deviceId);
    if (opts.customerId) {
      const linked = data.customerDevices[opts.customerId];
      if (linked && data.users[linked]) ids.add(linked);
      for (const user of Object.values(data.users)) {
        if (user.customerId === opts.customerId) ids.add(user.deviceId);
      }
    }
    let consumed = 0;
    ids.forEach((id) => {
      const user = data.users[id];
      if (!user) return;
      const days = user.pendingInviteDays || 0;
      if (days <= 0) return;
      user.pendingInviteDays = 0;
      user.inviteRewardDaysGranted = (user.inviteRewardDaysGranted || 0) + days;
      consumed = Math.max(consumed, days);
    });
    return { write: consumed > 0, result: consumed };
  });
}

export async function pendingInviteDaysFor(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): Promise<number> {
  const data = await readGrowth();
  let days = 0;
  if (opts.deviceId && data.users[opts.deviceId]) {
    days = Math.max(days, data.users[opts.deviceId].pendingInviteDays || 0);
  }
  if (opts.customerId) {
    const linked = data.customerDevices[opts.customerId];
    if (linked && data.users[linked]) {
      days = Math.max(days, data.users[linked].pendingInviteDays || 0);
    }
    for (const user of Object.values(data.users)) {
      if (user.customerId === opts.customerId) {
        days = Math.max(days, user.pendingInviteDays || 0);
      }
    }
  }
  return days;
}

export async function recordInviteRewardGrant(
  inviterDeviceId: string,
  fromDeviceId: string,
  days: number
): Promise<void> {
  await withGrowth((data) => {
    const inviter = data.users[inviterDeviceId];
    if (!inviter) return { write: false, result: undefined };
    inviter.inviteRewardDaysGranted = (inviter.inviteRewardDaysGranted || 0) + days;
    inviter.grants.push({
      kind: "invite_reward",
      days,
      grantedAt: new Date().toISOString(),
      fromDeviceId,
    });
    return { write: true, result: undefined };
  });
}

export async function inviteRewardDaysRemaining(deviceId: string): Promise<number> {
  const user = await getGrowthUser(deviceId);
  if (!user) return GRANT_BANK_CAP_DAYS;
  const used =
    (user.inviteRewardDaysGranted || 0) + (user.pendingInviteDays || 0);
  return Math.max(0, GRANT_BANK_CAP_DAYS - used);
}

/**
 * Claim one of the first-100 early-reporter trial slots.
 * Existing cookie-era claims stay counted so the remaining number stays accurate.
 */
export async function claimEarlyReporterSlot(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): Promise<{ claimed: boolean; remaining: number }> {
  return withGrowth<{ claimed: boolean; remaining: number }>((data) => {
    const deviceId = opts.deviceId || null;
    const customerId = opts.customerId || null;
    if (deviceId) ensureUserInFile(data, deviceId);

    const alreadyDevice = Boolean(
      deviceId && data.earlyReporterDeviceIds.includes(deviceId)
    );
    const alreadyCustomer = Boolean(
      customerId && data.earlyReporterCustomerIds.includes(customerId)
    );
    const user = deviceId ? data.users[deviceId] : undefined;
    if (alreadyDevice || alreadyCustomer || user?.earlyReporterGranted) {
      if (user && !user.earlyReporterGranted) user.earlyReporterGranted = true;
      return {
        write: true,
        result: {
          claimed: true,
          remaining: Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount),
        },
      };
    }
    if (data.earlyReporterCount >= EARLY_REPORTER_CAP) {
      return { write: true, result: { claimed: false, remaining: 0 } };
    }

    data.earlyReporterCount += 1;
    if (deviceId) {
      data.earlyReporterDeviceIds.push(deviceId);
      if (user) {
        user.earlyReporterGranted = true;
        user.trialClaimedAt = new Date().toISOString();
      }
    }
    if (customerId && !data.earlyReporterCustomerIds.includes(customerId)) {
      data.earlyReporterCustomerIds.push(customerId);
    }
    return {
      write: true,
      result: {
        claimed: true,
        remaining: Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount),
      },
    };
  });
}

export async function releaseEarlyReporterSlot(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): Promise<void> {
  await withGrowth((data) => {
    const deviceId = opts.deviceId || null;
    const customerId = opts.customerId || null;
    let released = false;
    if (deviceId && data.earlyReporterDeviceIds.includes(deviceId)) {
      data.earlyReporterDeviceIds = data.earlyReporterDeviceIds.filter(
        (id) => id !== deviceId
      );
      const user = data.users[deviceId];
      if (user) user.earlyReporterGranted = false;
      released = true;
    }
    if (customerId && data.earlyReporterCustomerIds.includes(customerId)) {
      data.earlyReporterCustomerIds = data.earlyReporterCustomerIds.filter(
        (id) => id !== customerId
      );
      released = true;
    }
    if (released) {
      data.earlyReporterCount = Math.max(0, data.earlyReporterCount - 1);
    }
    return { write: true, result: undefined };
  });
}

export async function markTrialClaimed(deviceId: string): Promise<void> {
  await withGrowth((data) => {
    const user = ensureUserInFile(data, deviceId);
    user.trialClaimedAt = user.trialClaimedAt || new Date().toISOString();
    return { write: true, result: undefined };
  });
}

export async function eligibleForEarlyReporterTrial(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): Promise<boolean> {
  const data = await readGrowth();
  if (opts.deviceId) {
    const user = data.users[opts.deviceId];
    if (!user?.firstPingAt) return false;
    if (
      user.earlyReporterGranted ||
      data.earlyReporterDeviceIds.includes(opts.deviceId)
    ) {
      return false;
    }
  }
  if (
    opts.customerId &&
    data.earlyReporterCustomerIds.includes(opts.customerId)
  ) {
    return false;
  }
  return data.earlyReporterCount < EARLY_REPORTER_CAP;
}
