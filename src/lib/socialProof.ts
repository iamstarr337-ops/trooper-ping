import { CAMERA_STATE_COUNT } from "@/lib/cameras/types";

export const ACTIVE_NEARBY_MIN = 10;
export const REPORTS_WEEK_MIN = 5;
export const SOCIAL_PROOF_ROTATE_MS = 6000;

export interface SocialProofStats {
  activeNearby: number;
  reportsLast7Days: number;
  cameraStates: number;
}

export function camerasProofLine(
  cameraStates: number = CAMERA_STATE_COUNT
): string {
  return `Live traffic cameras in ${cameraStates} states`;
}

export function qualifyingSocialProofLines(
  stats: SocialProofStats | null | undefined
): string[] {
  const lines: string[] = [];
  const active = stats?.activeNearby ?? 0;
  const reports = stats?.reportsLast7Days ?? 0;
  const cameras = stats?.cameraStates ?? CAMERA_STATE_COUNT;

  if (active >= ACTIVE_NEARBY_MIN) {
    lines.push(`🟢 ${active} drivers active nearby`);
  }
  if (reports >= REPORTS_WEEK_MIN) {
    lines.push(`${reports} trooper reports this week nearby`);
  }
  lines.push(camerasProofLine(cameras));
  return lines;
}

/** One line for the paywall: drivers, else reports, else cameras. */
export function paywallSocialProofLine(
  stats: SocialProofStats | null | undefined
): string {
  const active = stats?.activeNearby ?? 0;
  const reports = stats?.reportsLast7Days ?? 0;
  const cameras = stats?.cameraStates ?? CAMERA_STATE_COUNT;
  if (active >= ACTIVE_NEARBY_MIN) {
    return `🟢 ${active} drivers active nearby`;
  }
  if (reports >= REPORTS_WEEK_MIN) {
    return `${reports} trooper reports this week nearby`;
  }
  return camerasProofLine(cameras);
}
