import { createHmac } from "crypto";

const E164_RE = /^\+[1-9]\d{7,14}$/;

/** Normalize a US-friendly phone string to E.164. Returns null if invalid. */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/[^\d+]/g, "");
  let e164 = digits;
  if (e164.startsWith("00")) e164 = `+${e164.slice(2)}`;
  if (!e164.startsWith("+")) {
    const only = e164.replace(/\D/g, "");
    if (only.length === 10) e164 = `+1${only}`;
    else if (only.length === 11 && only.startsWith("1")) e164 = `+${only}`;
    else return null;
  } else {
    e164 = `+${e164.slice(1).replace(/\D/g, "")}`;
  }
  return E164_RE.test(e164) ? e164 : null;
}

function hashSalt(): string {
  return (
    process.env.PHONE_HASH_SALT ||
    process.env.SESSION_SECRET ||
    "dev-insecure-phone-hash-salt"
  );
}

/** Salted HMAC of the E.164 number. Never persist the raw phone. */
export function hashPhone(e164: string): string {
  return createHmac("sha256", hashSalt()).update(e164).digest("hex");
}
