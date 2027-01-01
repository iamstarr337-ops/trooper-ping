/** Drop road alerts whose provider end time, or a parsed "through" date, is in the past. */

const THROUGH_DATE =
  /\bthrough\s+(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+)?(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})/i;

export function parseAlertEndMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) return parsed;
  const mdy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!mdy) return null;
  const month = Number(mdy[1]);
  const day = Number(mdy[2]);
  let year = Number(mdy[3]);
  if (year < 100) year += 2000;
  const end = Date.UTC(year, month - 1, day, 23, 59, 59);
  return Number.isFinite(end) ? end : null;
}

export function parseThroughDateMs(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = text.match(THROUGH_DATE);
  if (!match?.[1]) return null;
  return parseAlertEndMs(match[1]);
}

export function alertEndMs(alert: {
  endsAt?: string | number | null;
  detail?: string | null;
  title?: string | null;
}): number | null {
  const fromField = parseAlertEndMs(alert.endsAt ?? null);
  if (fromField != null) return fromField;
  return (
    parseThroughDateMs(alert.detail) ?? parseThroughDateMs(alert.title) ?? null
  );
}

export function isRoadAlertExpired(
  alert: {
    endsAt?: string | number | null;
    detail?: string | null;
    title?: string | null;
  },
  nowMs = Date.now()
): boolean {
  const endMs = alertEndMs(alert);
  return endMs != null && endMs < nowMs;
}
