/**
 * Server-side trial abuse records: card fingerprints and emails that already
 * received a Pro trial. Persistence is isolated here for a later Postgres swap.
 */

import { readJsonFile, writeJsonFile } from "./jsonStore";

const FILE = "trials.json";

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

function emptyFile(): TrialFile {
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

function read(): TrialFile {
  const raw = readJsonFile<Partial<TrialFile>>(FILE, emptyFile());
  return {
    fingerprints:
      raw.fingerprints && typeof raw.fingerprints === "object"
        ? raw.fingerprints
        : {},
    emails: raw.emails && typeof raw.emails === "object" ? raw.emails : {},
    processedSubscriptions:
      raw.processedSubscriptions && typeof raw.processedSubscriptions === "object"
        ? raw.processedSubscriptions
        : {},
    consumedCheckouts:
      raw.consumedCheckouts && typeof raw.consumedCheckouts === "object"
        ? raw.consumedCheckouts
        : {},
  };
}

function write(data: TrialFile): void {
  writeJsonFile(FILE, data);
}

export function fingerprintTrialRecord(
  fingerprint: string | null | undefined
): TrialUseRecord | null {
  if (!fingerprint) return null;
  return read().fingerprints[fingerprint] || null;
}

export function emailTrialRecord(
  email: string | null | undefined
): TrialUseRecord | null {
  const key = normalizeEmail(email);
  if (!key) return null;
  return read().emails[key] || null;
}

export function fingerprintAlreadyUsedTrial(
  fingerprint: string | null | undefined,
  customerId?: string | null
): boolean {
  const rec = fingerprintTrialRecord(fingerprint);
  if (!rec) return false;
  if (customerId && rec.customerId === customerId) return false;
  return true;
}

export function emailAlreadyUsedTrial(
  email: string | null | undefined,
  customerId?: string | null
): boolean {
  const rec = emailTrialRecord(email);
  if (!rec) return false;
  if (customerId && rec.customerId === customerId) return false;
  return true;
}

export function subscriptionAlreadyProcessed(subscriptionId: string): boolean {
  if (!subscriptionId) return false;
  return Boolean(read().processedSubscriptions[subscriptionId]);
}

export function markSubscriptionProcessed(
  subscriptionId: string,
  customerId: string
): void {
  if (!subscriptionId) return;
  const data = read();
  data.processedSubscriptions[subscriptionId] = customerId;
  write(data);
}

export function checkoutAlreadyConsumed(sessionId: string): boolean {
  if (!sessionId) return false;
  return Boolean(read().consumedCheckouts[sessionId]);
}

export function markCheckoutConsumed(sessionId: string, customerId: string): void {
  if (!sessionId) return;
  const data = read();
  data.consumedCheckouts[sessionId] = customerId;
  write(data);
}

export function recordTrialUse(input: {
  customerId: string;
  email?: string | null;
  fingerprint?: string | null;
  subscriptionId?: string | null;
  revoked?: boolean;
}): void {
  const data = read();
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
  write(data);
}
