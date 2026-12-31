/**
 * App-side growth store: device users, invite codes, referrals, and
 * leftover time-limited Pro grants. New Pro trials go through Stripe.
 * Stripe subscriptions stay in subscribers.json.
 *
 * Render free disks are ephemeral, so this file can reset on restart —
 * same limitation as the other JSON stores.
 */

import fs from "fs";
import path from "path";
import { randomBytes } from "crypto";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "growth.json");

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

function emptyFile(): GrowthFile {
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

function readFile(): GrowthFile {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const empty = emptyFile();
    fs.writeFileSync(DATA_FILE, JSON.stringify(empty, null, 2), "utf8");
    return empty;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) as Partial<GrowthFile>;
    const users: Record<string, GrowthUser> = {};
    if (parsed.users && typeof parsed.users === "object") {
      for (const [id, raw] of Object.entries(parsed.users)) {
        const user = normalizeUser(raw as Partial<GrowthUser>);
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
  } catch {
    return emptyFile();
  }
}

function writeFile(data: GrowthFile): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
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

export function ensureGrowthUser(deviceId: string): GrowthUser {
  const data = readFile();
  const before = data.users[deviceId];
  const user = ensureUserInFile(data, deviceId);
  if (!before) writeFile(data);
  return user;
}

export function getGrowthUser(deviceId: string): GrowthUser | null {
  const data = readFile();
  return data.users[deviceId] || null;
}

export function getDeviceIdForCustomer(customerId: string): string | null {
  const data = readFile();
  return data.customerDevices[customerId] || null;
}

export function linkCustomerToDevice(deviceId: string, customerId: string): void {
  if (!deviceId || !customerId) return;
  const data = readFile();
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
  writeFile(data);
}

export function activeGrantExpiresAt(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): string | null {
  const data = readFile();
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

export function hasActiveGrant(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): boolean {
  return Boolean(activeGrantExpiresAt(opts));
}

export function earlyReporterRemaining(): number {
  const data = readFile();
  return Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount);
}

export function publicGrowthState(deviceId: string): GrowthPublicState {
  const data = readFile();
  const existed = Boolean(data.users[deviceId]);
  const user = ensureUserInFile(data, deviceId);
  if (!existed) writeFile(data);
  const grantExpiresAt = activeGrantExpiresAt({
    deviceId,
    customerId: user.customerId,
  });
  return {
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
  };
}

/**
 * Persist first-touch referrer for a new visitor.
 * Existing reporters and already-attributed devices keep their original state.
 */
export function persistReferrer(
  deviceId: string,
  rawCode: unknown
): { ok: boolean; stored: boolean; reason?: string; code?: string } {
  const code = normalizeInviteCode(rawCode);
  if (!code) return { ok: false, stored: false, reason: "invalid_code" };

  const data = readFile();
  const user = ensureUserInFile(data, deviceId);
  const inviterId = data.inviteCodes[code];
  if (!inviterId || !data.users[inviterId]) {
    writeFile(data);
    return { ok: false, stored: false, reason: "unknown_code" };
  }
  if (inviterId === deviceId || user.inviteCode === code) {
    writeFile(data);
    return { ok: false, stored: false, reason: "self_referral" };
  }
  if (user.customerId && data.users[inviterId].customerId === user.customerId) {
    writeFile(data);
    return { ok: false, stored: false, reason: "self_referral" };
  }
  if (user.firstPingAt) {
    writeFile(data);
    return { ok: false, stored: false, reason: "not_new_visitor" };
  }
  if (user.referredBy) {
    writeFile(data);
    return { ok: true, stored: false, reason: "already_attributed", code: user.referredBy };
  }

  user.referredBy = code;
  user.referredByDeviceId = inviterId;
  writeFile(data);
  return { ok: true, stored: true, code };
}

export function recordFirstPing(
  deviceId: string,
  opts?: { customerId?: string | null; refCode?: string | null }
): FirstPingResult {
  const data = readFile();
  const user = ensureUserInFile(data, deviceId);
  if (opts?.customerId) {
    user.customerId = opts.customerId;
    data.customerDevices[opts.customerId] = deviceId;
  }

  const remainingBefore = Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount);

  if (user.firstPingAt) {
    writeFile(data);
    return {
      firstPing: false,
      earlyReporterGranted: false,
      inviteRewardGranted: false,
      inviteRewardQueued: user.inviteRewardPending,
      grantExpiresAt: isGrantActive(user.grantExpiresAt) ? user.grantExpiresAt! : null,
      earlyReporterRemaining: remainingBefore,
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

  writeFile(data);
  return {
    firstPing: true,
    earlyReporterGranted: false,
    inviteRewardGranted: false,
    inviteRewardQueued,
    grantExpiresAt: isGrantActive(user.grantExpiresAt) ? user.grantExpiresAt! : null,
    earlyReporterRemaining: Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount),
  };
}

export function markPhoneVerified(
  deviceId: string,
  phoneHash: string
): GrowthUser {
  const data = readFile();
  const user = ensureUserInFile(data, deviceId);
  user.phoneVerifiedAt = user.phoneVerifiedAt || new Date().toISOString();
  user.phoneHash = phoneHash;
  writeFile(data);
  return user;
}

export function inviteeReadyForReward(deviceId: string): {
  ready: boolean;
  inviterId: string | null;
  user: GrowthUser | null;
} {
  const data = readFile();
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

export function markInviteRewardSettled(inviteeDeviceId: string): void {
  const data = readFile();
  const user = data.users[inviteeDeviceId];
  if (!user) return;
  user.referralRewarded = true;
  user.inviteRewardPending = false;
  writeFile(data);
}

export function addPendingInviteDays(deviceId: string, days: number): number {
  const data = readFile();
  const user = ensureUserInFile(data, deviceId);
  const used =
    (user.inviteRewardDaysGranted || 0) + (user.pendingInviteDays || 0);
  const remainingCap = Math.max(0, GRANT_BANK_CAP_DAYS - used);
  const add = Math.max(0, Math.min(days, remainingCap));
  user.pendingInviteDays = (user.pendingInviteDays || 0) + add;
  writeFile(data);
  return add;
}

export function consumePendingInviteDays(deviceId: string): number {
  const data = readFile();
  const user = data.users[deviceId];
  if (!user) return 0;
  const days = user.pendingInviteDays || 0;
  user.pendingInviteDays = 0;
  user.inviteRewardDaysGranted = (user.inviteRewardDaysGranted || 0) + days;
  writeFile(data);
  return days;
}

export function consumePendingInviteDaysFor(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): number {
  const data = readFile();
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
  if (consumed > 0) writeFile(data);
  return consumed;
}

export function pendingInviteDaysFor(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): number {
  const data = readFile();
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

export function recordInviteRewardGrant(
  inviterDeviceId: string,
  fromDeviceId: string,
  days: number
): void {
  const data = readFile();
  const inviter = data.users[inviterDeviceId];
  if (!inviter) return;
  inviter.inviteRewardDaysGranted = (inviter.inviteRewardDaysGranted || 0) + days;
  inviter.grants.push({
    kind: "invite_reward",
    days,
    grantedAt: new Date().toISOString(),
    fromDeviceId,
  });
  writeFile(data);
}

export function inviteRewardDaysRemaining(deviceId: string): number {
  const user = getGrowthUser(deviceId);
  if (!user) return GRANT_BANK_CAP_DAYS;
  const used =
    (user.inviteRewardDaysGranted || 0) + (user.pendingInviteDays || 0);
  return Math.max(0, GRANT_BANK_CAP_DAYS - used);
}

/**
 * Claim one of the first-100 early-reporter trial slots.
 * Existing cookie-era claims stay counted so the remaining number stays accurate.
 */
export function claimEarlyReporterSlot(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): { claimed: boolean; remaining: number } {
  const data = readFile();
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
    writeFile(data);
    return {
      claimed: true,
      remaining: Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount),
    };
  }
  if (data.earlyReporterCount >= EARLY_REPORTER_CAP) {
    writeFile(data);
    return { claimed: false, remaining: 0 };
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
  writeFile(data);
  return {
    claimed: true,
    remaining: Math.max(0, EARLY_REPORTER_CAP - data.earlyReporterCount),
  };
}

export function releaseEarlyReporterSlot(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): void {
  const data = readFile();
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
  writeFile(data);
}

export function markTrialClaimed(deviceId: string): void {
  const data = readFile();
  const user = ensureUserInFile(data, deviceId);
  user.trialClaimedAt = user.trialClaimedAt || new Date().toISOString();
  writeFile(data);
}

export function eligibleForEarlyReporterTrial(opts: {
  deviceId?: string | null;
  customerId?: string | null;
}): boolean {
  const data = readFile();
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
