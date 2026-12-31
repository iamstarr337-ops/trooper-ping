/**
 * Coarse driver presence for honest nearby-activity counts.
 * Stores device id + ~1 km location only. No PII.
 */

import { distanceKm, isValidLatLng } from "./geo";
import { readDoc, withDocLock } from "./appStore";

export const PRESENCE_ACTIVE_MS = 15 * 60 * 1000;
export const PRESENCE_NEARBY_MILES = 25;
export const PRESENCE_NEARBY_KM = PRESENCE_NEARBY_MILES * 1.609344;

export interface PresenceRecord {
  lat: number;
  lng: number;
  at: string;
}

interface PresenceFile {
  devices: Record<string, PresenceRecord>;
}

/** Round to ~1 km (2 decimal degrees ≈ 1.1 km latitude). */
export function roundCoarseCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

export function coarseLocation(
  lat: number,
  lng: number
): { lat: number; lng: number } | null {
  if (!isValidLatLng(lat, lng)) return null;
  return { lat: roundCoarseCoord(lat), lng: roundCoarseCoord(lng) };
}

export function emptyPresenceFile(): PresenceFile {
  return { devices: {} };
}

function parsePresence(raw: unknown): PresenceFile {
  const devices: Record<string, PresenceRecord> = {};
  const parsed = raw && typeof raw === "object" ? (raw as Partial<PresenceFile>) : {};
  if (parsed.devices && typeof parsed.devices === "object") {
    for (const [id, recRaw] of Object.entries(parsed.devices)) {
      if (!id || !recRaw || typeof recRaw !== "object") continue;
      const rec = recRaw as Partial<PresenceRecord>;
      if (!isValidLatLng(Number(rec.lat), Number(rec.lng))) continue;
      if (typeof rec.at !== "string" || !Number.isFinite(Date.parse(rec.at))) {
        continue;
      }
      devices[id] = {
        lat: roundCoarseCoord(Number(rec.lat)),
        lng: roundCoarseCoord(Number(rec.lng)),
        at: rec.at,
      };
    }
  }
  return { devices };
}

function pruneDevices(
  devices: Record<string, PresenceRecord>,
  now = Date.now()
): { devices: Record<string, PresenceRecord>; changed: boolean } {
  const kept: Record<string, PresenceRecord> = {};
  let changed = false;
  for (const [id, rec] of Object.entries(devices)) {
    const at = Date.parse(rec.at);
    if (!Number.isFinite(at) || now - at > PRESENCE_ACTIVE_MS) {
      changed = true;
      continue;
    }
    kept[id] = rec;
  }
  return { devices: kept, changed };
}

export async function recordPresence(
  deviceId: string,
  lat: number,
  lng: number,
  now = Date.now()
): Promise<PresenceRecord | null> {
  if (!deviceId) return null;
  const coarse = coarseLocation(lat, lng);
  if (!coarse) return null;
  return withDocLock("presence", (current) => {
    const data = parsePresence(current);
    const pruned = pruneDevices(data.devices, now);
    const record: PresenceRecord = {
      lat: coarse.lat,
      lng: coarse.lng,
      at: new Date(now).toISOString(),
    };
    pruned.devices[deviceId] = record;
    return { next: { devices: pruned.devices }, result: record };
  });
}

export async function countActiveNearby(
  lat: number,
  lng: number,
  now = Date.now()
): Promise<number> {
  const data = parsePresence(await readDoc("presence"));
  const pruned = pruneDevices(data.devices, now);
  if (pruned.changed) {
    await withDocLock("presence", (current) => {
      const latest = parsePresence(current);
      const next = pruneDevices(latest.devices, now);
      return { next: { devices: next.devices }, result: undefined };
    });
  }
  let count = 0;
  for (const rec of Object.values(pruned.devices)) {
    if (distanceKm(lat, lng, rec.lat, rec.lng) <= PRESENCE_NEARBY_KM) {
      count += 1;
    }
  }
  return count;
}
