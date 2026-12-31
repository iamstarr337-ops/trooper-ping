import type { SmsCheckResult, SmsSendResult, SmsVerifier } from "./types";

function basicAuth(sid: string, token: string): string {
  return Buffer.from(`${sid}:${token}`).toString("base64");
}

export function twilioVerifyConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_VERIFY_SERVICE_SID
  );
}

export function createTwilioVerify(): SmsVerifier | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID;
  if (!accountSid || !authToken || !serviceSid) return null;

  const auth = basicAuth(accountSid, authToken);
  const base = `https://verify.twilio.com/v2/Services/${encodeURIComponent(serviceSid)}`;

  return {
    name: "twilio-verify",
    async sendCode(e164: string): Promise<SmsSendResult> {
      try {
        const body = new URLSearchParams({ To: e164, Channel: "sms" });
        const res = await fetch(`${base}/Verifications`, {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          console.error("[twilio-verify] send", res.status, text.slice(0, 200));
          return { ok: false, error: "sms_send_failed" };
        }
        return { ok: true };
      } catch (err) {
        console.error("[twilio-verify] send", err);
        return { ok: false, error: "sms_send_failed" };
      }
    },
    async checkCode(e164: string, code: string): Promise<SmsCheckResult> {
      try {
        const body = new URLSearchParams({ To: e164, Code: code });
        const res = await fetch(`${base}/VerificationCheck`, {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body,
        });
        const data = (await res.json().catch(() => ({}))) as {
          status?: string;
        };
        if (!res.ok) {
          return { ok: false, approved: false, error: "sms_check_failed" };
        }
        return { ok: true, approved: data.status === "approved" };
      } catch (err) {
        console.error("[twilio-verify] check", err);
        return { ok: false, approved: false, error: "sms_check_failed" };
      }
    },
  };
}
