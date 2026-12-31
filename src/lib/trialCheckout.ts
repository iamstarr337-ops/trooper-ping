import {
  EARLY_REPORTER_DAYS,
  GRANT_BANK_CAP_DAYS,
  eligibleForEarlyReporterTrial,
  pendingInviteDaysFor,
} from "./growth";
import { emailAlreadyUsedTrial } from "./trialStore";

export const STANDARD_TRIAL_DAYS = 7;
export const TRIAL_ALREADY_USED_MESSAGE =
  "Trial already used on this card, subscribe for $5.99/mo";

export interface TrialOffer {
  trialDays: number;
  earlyReporter: boolean;
  pendingInviteDays: number;
  trialAlreadyUsed: boolean;
}

export function trialOfferForCheckout(opts: {
  deviceId?: string | null;
  customerId?: string | null;
  email?: string | null;
}): TrialOffer {
  const pendingInviteDays = pendingInviteDaysFor({
    deviceId: opts.deviceId,
    customerId: opts.customerId,
  });
  const trialAlreadyUsed = emailAlreadyUsedTrial(opts.email, opts.customerId);
  if (trialAlreadyUsed) {
    return {
      trialDays: 0,
      earlyReporter: false,
      pendingInviteDays,
      trialAlreadyUsed: true,
    };
  }
  const earlyReporter = eligibleForEarlyReporterTrial({
    deviceId: opts.deviceId,
    customerId: opts.customerId,
  });
  const base = earlyReporter ? EARLY_REPORTER_DAYS : STANDARD_TRIAL_DAYS;
  const trialDays = Math.min(GRANT_BANK_CAP_DAYS, base + pendingInviteDays);
  return {
    trialDays,
    earlyReporter,
    pendingInviteDays,
    trialAlreadyUsed: false,
  };
}

export function trialBillingCopy(trialDays: number): string {
  if (trialDays > 0) {
    return `Start a ${trialDays}-day trial. A card is required. After the trial, Pro bills $5.99/mo unless you cancel. Cancel anytime.`;
  }
  return "Subscribe for $5.99/mo. Cancel anytime.";
}
