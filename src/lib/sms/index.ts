import { createTwilioVerify, twilioVerifyConfigured } from "./twilioVerify";
import type { SmsVerifier } from "./types";

export type { SmsCheckResult, SmsSendResult, SmsVerifier } from "./types";
export { twilioVerifyConfigured };

export function phoneVerificationAvailable(): boolean {
  return twilioVerifyConfigured();
}

export function getSmsVerifier(): SmsVerifier | null {
  return createTwilioVerify();
}
