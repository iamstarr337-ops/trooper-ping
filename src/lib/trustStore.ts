import fs from "fs";
import path from "path";
import {
  TRUST_NEUTRAL,
  clampTrust,
  trustTierFromScore,
  type TrustTier,
} from "./trustPolicy";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "trust.json");

export interface ReporterTrust {
  reporterId: string;
  score: number;
  reports: number;
  confirms: number;
  gone: number;
  unconfirmed: number;
  flags: number;
  updatedAt: string;
}

function ensureFile(): Record<string, ReporterTrust> {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, "{}", "utf8");
    return {};
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as Record<string, ReporterTrust>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(map: Record<string, ReporterTrust>): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(map, null, 2), "utf8");
}

function blank(reporterId: string): ReporterTrust {
  return {
    reporterId,
    score: TRUST_NEUTRAL,
    reports: 0,
    confirms: 0,
    gone: 0,
    unconfirmed: 0,
    flags: 0,
    updatedAt: new Date().toISOString(),
  };
}

function normalize(raw: Partial<ReporterTrust> | undefined, reporterId: string): ReporterTrust {
  const base = blank(reporterId);
  if (!raw || typeof raw !== "object") return base;
  return {
    reporterId,
    score: clampTrust(Number(raw.score)),
    reports: Number.isFinite(raw.reports) ? Math.max(0, Number(raw.reports)) : 0,
    confirms: Number.isFinite(raw.confirms) ? Math.max(0, Number(raw.confirms)) : 0,
    gone: Number.isFinite(raw.gone) ? Math.max(0, Number(raw.gone)) : 0,
    unconfirmed: Number.isFinite(raw.unconfirmed)
      ? Math.max(0, Number(raw.unconfirmed))
      : 0,
    flags: Number.isFinite(raw.flags) ? Math.max(0, Number(raw.flags)) : 0,
    updatedAt:
      typeof raw.updatedAt === "string" ? raw.updatedAt : base.updatedAt,
  };
}

export function getReporterTrust(reporterId: string): ReporterTrust {
  if (!reporterId) return blank("unknown");
  const map = ensureFile();
  return normalize(map[reporterId], reporterId);
}

export function getReporterTier(reporterId: string | undefined): TrustTier {
  if (!reporterId) return "neutral";
  return trustTierFromScore(getReporterTrust(reporterId).score);
}

export function isTrustedReporter(reporterId: string | undefined): boolean {
  return getReporterTier(reporterId) === "high";
}

function mutate(
  reporterId: string,
  update: (current: ReporterTrust) => ReporterTrust
): ReporterTrust {
  if (!reporterId) return blank("unknown");
  const map = ensureFile();
  const next = update(normalize(map[reporterId], reporterId));
  next.score = clampTrust(next.score);
  next.updatedAt = new Date().toISOString();
  map[reporterId] = next;
  writeAll(map);
  return next;
}

export function recordReporterPing(reporterId: string): ReporterTrust {
  return mutate(reporterId, (current) => ({
    ...current,
    reports: current.reports + 1,
  }));
}

export function applyTrustDelta(
  reporterId: string | undefined,
  delta: number,
  field?: "confirms" | "gone" | "unconfirmed" | "flags"
): ReporterTrust | null {
  if (!reporterId) return null;
  return mutate(reporterId, (current) => ({
    ...current,
    score: current.score + delta,
    confirms: current.confirms + (field === "confirms" ? 1 : 0),
    gone: current.gone + (field === "gone" ? 1 : 0),
    unconfirmed: current.unconfirmed + (field === "unconfirmed" ? 1 : 0),
    flags: current.flags + (field === "flags" ? 1 : 0),
  }));
}
