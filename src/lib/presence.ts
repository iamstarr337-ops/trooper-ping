/**
 * Coarse driver presence for honest nearby-activity counts.
 * Stores device id + ~1 km location only. No PII.
 */

import fs from "fs";
import path from "path";
import { distanceKm, isValidLatLng } from "./geo";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "presence.json");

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

function emptyFile(): PresenceFile {
  return { devices: {} };
}

function readFile(): PresenceFile {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const empty = emptyFile();
    fs.writeFileSync(DATA_FILE, JSON.stringify(empty, null, 2), "utf8");
    return empty;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) as Partial<PresenceFile>;
    const devices: Record<string, PresenceRecord> = {};
    if (parsed.devices && typeof parsed.devices === "object") {
      for (const [id, raw] of Object.entries(parsed.devices)) {
        if (!id || !raw || typeof raw !== "object") continue;
        const rec = raw as Partial<PresenceRecord>;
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
  } catch {
    return emptyFile();
  }
}

function writeFile(data: PresenceFile): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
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

export function recordPresence(
  deviceId: string,
  lat: number,
  lng: number,
  now = Date.now()
): PresenceRecord | null {
  if (!deviceId) return null;
  const coarse = coarseLocation(lat, lng);
  if (!coarse) return null;
  const data = readFile();
  const pruned = pruneDevices(data.devices, now);
  const record: PresenceRecord = {
    lat: coarse.lat,
    lng: coarse.lng,
    at: new Date(now).toISOString(),
  };
  pruned.devices[deviceId] = record;
  writeFile({ devices: pruned.devices });
  return record;
}

export function countActiveNearby(
  lat: number,
  lng: number,
  now = Date.now()
): number {
  const data = readFile();
  const pruned = pruneDevices(data.devices, now);
  if (pruned.changed) writeFile({ devices: pruned.devices });
  let count = 0;
  for (const rec of Object.values(pruned.devices)) {
    if (distanceKm(lat, lng, rec.lat, rec.lng) <= PRESENCE_NEARBY_KM) {
      count += 1;
    }
  }
  return count;
}
