export interface SmsSendResult {
  ok: boolean;
  error?: string;
}

export interface SmsCheckResult {
  ok: boolean;
  approved: boolean;
  error?: string;
}

export interface SmsVerifier {
  readonly name: string;
  sendCode(e164: string): Promise<SmsSendResult>;
  checkCode(e164: string, code: string): Promise<SmsCheckResult>;
}
