import { readDoc, withDocLock } from "./appStore";

export type SubStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "incomplete"
  | "incomplete_expired"
  | "paused"
  | "none";

export interface Subscriber {
  customerId: string;
  email?: string;
  subscriptionId?: string;
  status: SubStatus;
  priceId?: string;
  updatedAt: string;
}

export function emptySubscribersFile(): Record<string, Subscriber> {
  return {};
}

function parseMap(raw: unknown): Record<string, Subscriber> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  return raw as Record<string, Subscriber>;
}

export function isActiveStatus(status: string | undefined | null): boolean {
  return status === "active" || status === "trialing";
}

export async function upsertSubscriber(sub: Subscriber): Promise<Subscriber> {
  return withDocLock("subscribers", (current) => {
    const map = parseMap(current);
    const next = { ...sub, updatedAt: new Date().toISOString() };
    map[sub.customerId] = next;
    if (sub.email) {
      map[`email:${sub.email.toLowerCase()}`] = next;
    }
    return { next: map, result: next };
  });
}

export async function getByCustomerId(customerId: string): Promise<Subscriber | null> {
  const map = parseMap(await readDoc("subscribers"));
  return map[customerId] || null;
}

export async function getByEmail(email: string): Promise<Subscriber | null> {
  const map = parseMap(await readDoc("subscribers"));
  return map[`email:${email.toLowerCase()}`] || null;
}

export async function markCanceled(customerId: string): Promise<void> {
  await withDocLock("subscribers", (current) => {
    const map = parseMap(current);
    const existing = map[customerId];
    if (!existing) return { next: map, result: undefined };
    const next = {
      ...existing,
      status: "canceled" as SubStatus,
      updatedAt: new Date().toISOString(),
    };
    map[customerId] = next;
    if (existing.email) {
      map[`email:${existing.email.toLowerCase()}`] = next;
    }
    return { next: map, result: undefined };
  });
}
