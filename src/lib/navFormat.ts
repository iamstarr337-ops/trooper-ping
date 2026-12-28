const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.28084;

/** Driver-facing distance: feet under 0.1 mi, then miles. */
export function formatNavDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return "0 ft";
  const miles = meters / METERS_PER_MILE;
  if (miles < 0.1) {
    const feet = Math.max(0, Math.round(meters * FEET_PER_METER));
    if (feet < 50) return `${feet} ft`;
    return `${Math.round(feet / 10) * 10} ft`;
  }
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export function formatNavDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.round(total / 60);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

/** Local clock time for an arrival `seconds` from `fromMs`. */
export function formatEtaClock(fromMs: number, seconds: number): string {
  const date = new Date(fromMs + Math.max(0, seconds) * 1000);
  let hours = date.getHours();
  const minutes = date.getMinutes();
  const suffix = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  return `${hours}:${minutes.toString().padStart(2, "0")} ${suffix}`;
}

/** Live-traffic HUD copy, or null when the route is not traffic-aware. */
export function formatTrafficBadge(route: {
  trafficAware?: boolean;
  trafficDelaySeconds?: number;
} | null | undefined): string | null {
  if (!route?.trafficAware) return null;
  const delay = Math.max(0, Math.round(route.trafficDelaySeconds || 0));
  if (delay < 60) return "Live traffic · Clear";
  const minutes = Math.max(1, Math.round(delay / 60));
  return `Live traffic · +${minutes} min delay`;
}

/** Lowercase the first letter so a cue can follow "In half a mile, ". */
export function spokenLead(instruction: string): string {
  const text = instruction.trim();
  if (!text) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}
