/**
 * Server-side trial abuse records: card fingerprints and emails that already
 * received a Pro trial.
 */

import { readDoc, withDocLock } from "./appStore";

export interface TrialUseRecord {
  customerId: string;
  email?: string;
  subscriptionId?: string;
  fingerprint?: string;
  usedAt: string;
  revoked?: boolean;
}

interface TrialFile {
  fingerprints: Record<string, TrialUseRecord>;
  emails: Record<string, TrialUseRecord>;
  processedSubscriptions: Record<string, string>;
  consumedCheckouts: Record<string, string>;
}

export function emptyTrialFile(): TrialFile {
  return {
    fingerprints: {},
    emails: {},
    processedSubscriptions: {},
    consumedCheckouts: {},
  };
}

function normalizeEmail(email: string | null | undefined): string | null {
  if (!email || typeof email !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.includes("@") ? trimmed : null;
}

function parseTrialFile(raw: unknown): TrialFile {
  const parsed = raw && typeof raw === "object" ? (raw as Partial<TrialFile>) : {};
  return {
    fingerprints:
      parsed.fingerprints && typeof parsed.fingerprints === "object"
        ? parsed.fingerprints
        : {},
    emails: parsed.emails && typeof parsed.emails === "object" ? parsed.emails : {},
    processedSubscriptions:
      parsed.processedSubscriptions && typeof parsed.processedSubscriptions === "object"
        ? parsed.processedSubscriptions
        : {},
    consumedCheckouts:
      parsed.consumedCheckouts && typeof parsed.consumedCheckouts === "object"
        ? parsed.consumedCheckouts
        : {},
  };
}

async function read(): Promise<TrialFile> {
  return parseTrialFile(await readDoc("trials"));
}

export async function fingerprintTrialRecord(
  fingerprint: string | null | undefined
): Promise<TrialUseRecord | null> {
  if (!fingerprint) return null;
  return (await read()).fingerprints[fingerprint] || null;
}

export async function emailTrialRecord(
  email: string | null | undefined
): Promise<TrialUseRecord | null> {
  const key = normalizeEmail(email);
  if (!key) return null;
  return (await read()).emails[key] || null;
}

export async function fingerprintAlreadyUsedTrial(
  fingerprint: string | null | undefined,
  customerId?: string | null
): Promise<boolean> {
  const rec = await fingerprintTrialRecord(fingerprint);
  if (!rec) return false;
  if (customerId && rec.customerId === customerId) return false;
  return true;
}

export async function emailAlreadyUsedTrial(
  email: string | null | undefined,
  customerId?: string | null
): Promise<boolean> {
  const rec = await emailTrialRecord(email);
  if (!rec) return false;
  if (customerId && rec.customerId === customerId) return false;
  return true;
}

export async function subscriptionAlreadyProcessed(
  subscriptionId: string
): Promise<boolean> {
  if (!subscriptionId) return false;
  return Boolean((await read()).processedSubscriptions[subscriptionId]);
}

export async function markSubscriptionProcessed(
  subscriptionId: string,
  customerId: string
): Promise<void> {
  if (!subscriptionId) return;
  await withDocLock("trials", (current) => {
    const data = parseTrialFile(current);
    data.processedSubscriptions[subscriptionId] = customerId;
    return { next: data, result: undefined };
  });
}

export async function checkoutAlreadyConsumed(sessionId: string): Promise<boolean> {
  if (!sessionId) return false;
  return Boolean((await read()).consumedCheckouts[sessionId]);
}

export async function markCheckoutConsumed(
  sessionId: string,
  customerId: string
): Promise<void> {
  if (!sessionId) return;
  await withDocLock("trials", (current) => {
    const data = parseTrialFile(current);
    data.consumedCheckouts[sessionId] = customerId;
    return { next: data, result: undefined };
  });
}

export async function recordTrialUse(input: {
  customerId: string;
  email?: string | null;
  fingerprint?: string | null;
  subscriptionId?: string | null;
  revoked?: boolean;
}): Promise<void> {
  await withDocLock("trials", (current) => {
    const data = parseTrialFile(current);
    const record: TrialUseRecord = {
      customerId: input.customerId,
      email: normalizeEmail(input.email) || undefined,
      subscriptionId: input.subscriptionId || undefined,
      fingerprint: input.fingerprint || undefined,
      usedAt: new Date().toISOString(),
      revoked: input.revoked === true ? true : undefined,
    };
    if (input.fingerprint) {
      const existing = data.fingerprints[input.fingerprint];
      if (!existing || existing.customerId === input.customerId) {
        data.fingerprints[input.fingerprint] = record;
      }
    }
    const email = normalizeEmail(input.email);
    if (email) {
      const existing = data.emails[email];
      if (!existing || existing.customerId === input.customerId) {
        data.emails[email] = record;
      }
    }
    if (input.subscriptionId) {
      data.processedSubscriptions[input.subscriptionId] = input.customerId;
    }
    return { next: data, result: undefined };
  });
}
