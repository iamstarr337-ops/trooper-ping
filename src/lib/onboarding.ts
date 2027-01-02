/** First-run onboarding gate. Stored in localStorage; never during navigation. */

export const ONBOARDING_DONE_KEY = "trooperping_onboarding_done";

export function readOnboardingDone(
  storage?: Pick<Storage, "getItem"> | null
): boolean {
  try {
    const store =
      storage ??
      (typeof window === "undefined" ? null : window.localStorage);
    if (!store) return false;
    return store.getItem(ONBOARDING_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeOnboardingDone(
  storage?: Pick<Storage, "setItem"> | null
): void {
  try {
    const store =
      storage ??
      (typeof window === "undefined" ? null : window.localStorage);
    store?.setItem(ONBOARDING_DONE_KEY, "1");
  } catch {
    /* private mode / blocked storage */
  }
}

export function shouldShowOnboarding(opts: {
  completed: boolean;
  navigating: boolean;
}): boolean {
  if (opts.completed) return false;
  if (opts.navigating) return false;
  return true;
}

export function onboardingTrialCopy(opts: {
  trialDays: number;
  trialAlreadyUsed?: boolean;
}): string | null {
  if (opts.trialAlreadyUsed) return null;
  if (!Number.isFinite(opts.trialDays) || opts.trialDays <= 0) return null;
  return `Free trial available.`;
}
