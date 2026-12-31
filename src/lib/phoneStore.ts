/**
 * One-phone-once invite verification records. Stores salted hashes only.
 */

import { readDoc, withDocLock } from "./appStore";

export interface PhoneClaim {
  hash: string;
  deviceId: string;
  claimedAt: string;
}

interface PhoneFile {
  hashes: Record<string, PhoneClaim>;
  devices: Record<string, string>;
}

export function emptyPhoneFile(): PhoneFile {
  return { hashes: {}, devices: {} };
}

function parsePhoneFile(raw: unknown): PhoneFile {
  const parsed = raw && typeof raw === "object" ? (raw as Partial<PhoneFile>) : {};
  return {
    hashes: parsed.hashes && typeof parsed.hashes === "object" ? parsed.hashes : {},
    devices: parsed.devices && typeof parsed.devices === "object" ? parsed.devices : {},
  };
}

async function read(): Promise<PhoneFile> {
  return parsePhoneFile(await readDoc("phones"));
}

export async function phoneHashClaim(hash: string): Promise<PhoneClaim | null> {
  if (!hash) return null;
  return (await read()).hashes[hash] || null;
}

export async function devicePhoneHash(deviceId: string): Promise<string | null> {
  if (!deviceId) return null;
  return (await read()).devices[deviceId] || null;
}

export async function phoneHashAlreadyUsed(
  hash: string,
  deviceId?: string | null
): Promise<boolean> {
  const claim = await phoneHashClaim(hash);
  if (!claim) return false;
  if (deviceId && claim.deviceId === deviceId) return false;
  return true;
}

export async function claimPhoneHash(
  hash: string,
  deviceId: string
): Promise<{
  ok: boolean;
  reason?: "already_used";
}> {
  return withDocLock<{ ok: boolean; reason?: "already_used" }>("phones", (current) => {
    const data = parsePhoneFile(current);
    const existing = data.hashes[hash];
    if (existing && existing.deviceId !== deviceId) {
      return { next: data, result: { ok: false, reason: "already_used" as const } };
    }
    const previousHash = data.devices[deviceId];
    if (previousHash && previousHash !== hash && data.hashes[previousHash]?.deviceId === deviceId) {
      delete data.hashes[previousHash];
    }
    data.hashes[hash] = {
      hash,
      deviceId,
      claimedAt: existing?.claimedAt || new Date().toISOString(),
    };
    data.devices[deviceId] = hash;
    return { next: data, result: { ok: true } };
  });
}
