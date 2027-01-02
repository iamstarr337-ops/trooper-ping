export type PingType = "moving" | "parked" | "speed_check";

export type PingVote = "still" | "gone";

export interface Ping {
  id: string;
  lat: number;
  lng: number;
  type: PingType;
  note?: string;
  createdAt: string; // ISO
  /** Last community confirmation. Freshness and fade use this when present. */
  freshAt?: string;
  flags: number;
  confirmations: number;
  goneVotes: number;
  anonymous: boolean;
  /**
   * Local demo/seed ping. Never counted in public social-proof stats.
   * Stripped before any API response.
   */
  demo?: boolean;
  /** Server-only voter ids. Stripped before any API response. */
  voteIds?: {
    still?: string[];
    gone?: string[];
  };
  /** Server-only reporter key. Never sent to other drivers. */
  reporterId?: string;
  /** Trust tier captured when the ping was created. Server-only. */
  trustTier?: "low" | "neutral" | "high";
  /**
   * Whether Pro proximity alerts may fire. Low-trust pings stay false until
   * a Still There confirmation. Safe to expose; does not identify the reporter.
   */
  alertReady?: boolean;
  /** True when a free viewer is seeing this ping 15+ minutes late. */
  delayed?: boolean;
}

export interface CreatePingBody {
  lat: number;
  lng: number;
  type: PingType;
  note?: string;
  anonymous?: boolean;
}

export const SOFT_EXPIRE_MS = 45 * 60 * 1000; // 45 min
export const HARD_EXPIRE_MS = 2 * 60 * 60 * 1000; // 2 hr
export const DEFAULT_RADIUS_KM = 50;
export const MAX_NOTE_LENGTH = 140;
export const MAX_FLAGS_BEFORE_HIDE = 5;
/** Distinct drivers marking a pin gone before it is cleared. */
export const MAX_GONE_VOTES = 3;
export const MAX_VOTE_IDS = 40;

export function isPingType(value: unknown): value is PingType {
  return value === "moving" || value === "parked" || value === "speed_check";
}

/** Accept the stored id and the driver-facing "Speed Check" label. */
export function parsePingType(value: unknown): PingType | null {
  if (isPingType(value)) return value;
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (normalized === "speed_check") return "speed_check";
  return null;
}

export function isPingVote(value: unknown): value is PingVote {
  return value === "still" || value === "gone";
}

export function pingFreshnessAt(ping: {
  createdAt: string;
  freshAt?: string;
}): string {
  return ping.freshAt || ping.createdAt;
}

export function pingTypeLabel(type: PingType): string {
  if (type === "speed_check") return "Speed Check";
  if (type === "moving") return "Moving";
  return "Parked / Posted";
}

export function alertTitle(type: PingType): string {
  return type === "speed_check" ? "Speed Check Ahead" : "Trooper Ahead";
}

export function alertBadge(type: PingType): string {
  return type === "speed_check" ? "Speed Check" : "Trooper";
}

/** Opacity 1 → ~0.25 over soft expire window; hidden after hard expire */
export function pingOpacity(createdAt: string, now = Date.now()): number {
  const age = now - new Date(createdAt).getTime();
  if (age >= HARD_EXPIRE_MS) return 0;
  if (age <= 0) return 1;
  if (age >= SOFT_EXPIRE_MS) {
    const t = (age - SOFT_EXPIRE_MS) / (HARD_EXPIRE_MS - SOFT_EXPIRE_MS);
    return Math.max(0.15, 0.35 * (1 - t));
  }
  return Math.max(0.35, 1 - (age / SOFT_EXPIRE_MS) * 0.65);
}

export function isHardExpired(createdAt: string, now = Date.now()): boolean {
  return now - new Date(createdAt).getTime() >= HARD_EXPIRE_MS;
}
