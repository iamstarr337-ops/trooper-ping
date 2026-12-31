/**
 * One-phone-once invite verification records. Stores salted hashes only.
 */

import { readJsonFile, writeJsonFile } from "./jsonStore";

const FILE = "phones.json";

export interface PhoneClaim {
  hash: string;
  deviceId: string;
  claimedAt: string;
}

interface PhoneFile {
  hashes: Record<string, PhoneClaim>;
  devices: Record<string, string>;
}

function emptyFile(): PhoneFile {
  return { hashes: {}, devices: {} };
}

function read(): PhoneFile {
  const raw = readJsonFile<Partial<PhoneFile>>(FILE, emptyFile());
  return {
    hashes: raw.hashes && typeof raw.hashes === "object" ? raw.hashes : {},
    devices: raw.devices && typeof raw.devices === "object" ? raw.devices : {},
  };
}

function write(data: PhoneFile): void {
  writeJsonFile(FILE, data);
}

export function phoneHashClaim(hash: string): PhoneClaim | null {
  if (!hash) return null;
  return read().hashes[hash] || null;
}

export function devicePhoneHash(deviceId: string): string | null {
  if (!deviceId) return null;
  return read().devices[deviceId] || null;
}

export function phoneHashAlreadyUsed(
  hash: string,
  deviceId?: string | null
): boolean {
  const claim = phoneHashClaim(hash);
  if (!claim) return false;
  if (deviceId && claim.deviceId === deviceId) return false;
  return true;
}

export function claimPhoneHash(hash: string, deviceId: string): {
  ok: boolean;
  reason?: "already_used";
} {
  const data = read();
  const existing = data.hashes[hash];
  if (existing && existing.deviceId !== deviceId) {
    return { ok: false, reason: "already_used" };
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
  write(data);
  return { ok: true };
}
