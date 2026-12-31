import {
  TRUST_NEUTRAL,
  clampTrust,
  trustTierFromScore,
  type TrustTier,
} from "./trustPolicy";
import { readDoc, withDocLock } from "./appStore";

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

export function emptyTrustFile(): Record<string, ReporterTrust> {
  return {};
}

function parseMap(raw: unknown): Record<string, ReporterTrust> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, ReporterTrust>;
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

export async function getReporterTrust(reporterId: string): Promise<ReporterTrust> {
  if (!reporterId) return blank("unknown");
  const map = parseMap(await readDoc("trust"));
  return normalize(map[reporterId], reporterId);
}

export async function getReporterTier(reporterId: string | undefined): Promise<TrustTier> {
  if (!reporterId) return "neutral";
  return trustTierFromScore((await getReporterTrust(reporterId)).score);
}

export async function isTrustedReporter(reporterId: string | undefined): Promise<boolean> {
  return (await getReporterTier(reporterId)) === "high";
}

async function mutate(
  reporterId: string,
  update: (current: ReporterTrust) => ReporterTrust
): Promise<ReporterTrust> {
  if (!reporterId) return blank("unknown");
  return withDocLock("trust", (current) => {
    const map = parseMap(current);
    const next = update(normalize(map[reporterId], reporterId));
    next.score = clampTrust(next.score);
    next.updatedAt = new Date().toISOString();
    map[reporterId] = next;
    return { next: map, result: next };
  });
}

export async function recordReporterPing(reporterId: string): Promise<ReporterTrust> {
  return mutate(reporterId, (current) => ({
    ...current,
    reports: current.reports + 1,
  }));
}

export async function applyTrustDelta(
  reporterId: string | undefined,
  delta: number,
  field?: "confirms" | "gone" | "unconfirmed" | "flags"
): Promise<ReporterTrust | null> {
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
