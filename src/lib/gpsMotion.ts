/** Shared easing for the user dot and the follow camera. */

export const GPS_MARKER_EASE_MS = 520;
export const GPS_CAMERA_EASE_MS = 520;
export const GPS_TELEPORT_M = 500;
export const GPS_MARKER_JITTER_M = 1.25;
export const GPS_CAMERA_JITTER_M = 4;
export const GPS_HEADING_JITTER_DEG = 8;

export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) ** 3;
}

/** Smallest signed turn from `from` to `to`, in degrees, within (-180, 180]. */
export function headingDelta(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

export function lerpHeading(from: number, to: number, t: number): number {
  return (from + headingDelta(from, to) * t + 360) % 360;
}
