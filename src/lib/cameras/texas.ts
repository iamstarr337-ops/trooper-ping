import { asFiniteNumber, cleanText, fetchJson } from "./fetch";
import { Camera, STATE_CREDITS } from "./types";

export const TX_DISTRICTS = [
  "ABL",
  "AMA",
  "ATL",
  "AUS",
  "BMT",
  "BRY",
  "CHS",
  "CRP",
  "DAL",
  "ELP",
  "FTW",
  "HOU",
  "LBB",
  "LFK",
  "LRD",
  "ODA",
  "PAR",
  "PHR",
  "SAT",
  "SJT",
  "TYL",
  "WAC",
  "WFS",
  "YKM",
] as const;

export type TxDistrict = (typeof TX_DISTRICTS)[number];

const DISTRICT_SET = new Set<string>(TX_DISTRICTS);

interface TxCam {
  icd_Id?: string;
  name?: string;
  latitude?: number;
  longitude?: number;
  hasSnapshot?: boolean;
}

interface TxPayload {
  roadwayCctvStatuses?: Record<string, TxCam[]>;
}

export function isTxDistrict(value: string): value is TxDistrict {
  return DISTRICT_SET.has(value.toUpperCase());
}

export function txSnapshotApiPath(district: string, icdId: string): string {
  return `/api/cameras/tx/${encodeURIComponent(`${district}|${icdId}`)}`;
}

export function parseTxSnapshotId(
  raw: string
): { district: TxDistrict; icdId: string } | null {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const sep = decoded.indexOf("|");
  if (sep <= 0) return null;
  const district = decoded.slice(0, sep).toUpperCase();
  const icdId = decoded.slice(sep + 1);
  if (!isTxDistrict(district) || !icdId) return null;
  return { district, icdId };
}

export function officialTxSnapshotUrl(district: string, icdId: string): string {
  const url = new URL(
    "https://its.txdot.gov/its/DistrictIts/GetCctvSnapshotByIcdId"
  );
  url.searchParams.set("districtCode", district);
  url.searchParams.set("icdId", icdId);
  return url.toString();
}

async function fetchDistrict(district: TxDistrict): Promise<Camera[]> {
  const data = await fetchJson<TxPayload>(
    `https://its.txdot.gov/its/DistrictIts/GetCctvStatusListByDistrict?districtCode=${district}`
  );
  const groups = data.roadwayCctvStatuses || {};
  const credit = STATE_CREDITS.TX;
  const out: Camera[] = [];
  for (const cams of Object.values(groups)) {
    if (!Array.isArray(cams)) continue;
    for (const cam of cams) {
      const lat = asFiniteNumber(cam.latitude);
      const lng = asFiniteNumber(cam.longitude);
      const icdId = cleanText(cam.icd_Id);
      if (lat == null || lng == null || !icdId) continue;
      out.push({
        id: `tx-${district}-${icdId}`,
        state: "TX",
        name: cleanText(cam.name) || icdId,
        lat,
        lng,
        snapshotUrl:
          cam.hasSnapshot === false
            ? null
            : txSnapshotApiPath(district, icdId),
        videoUrl: null,
        credit,
        sourceUrl: "https://its.txdot.gov/its/",
      });
    }
  }
  return out;
}

export async function fetchTexasCameras(): Promise<Camera[]> {
  const settled = await Promise.allSettled(
    TX_DISTRICTS.map((d) => fetchDistrict(d))
  );
  const out: Camera[] = [];
  let failures = 0;
  for (const result of settled) {
    if (result.status === "fulfilled") out.push(...result.value);
    else failures += 1;
  }
  if (!out.length && failures) {
    throw new Error("TxDOT cameras: all districts failed");
  }
  return out;
}

export async function fetchTexasSnapshotJpeg(
  district: TxDistrict,
  icdId: string
): Promise<Buffer> {
  const data = await fetchJson<{ snippet?: string }>(
    officialTxSnapshotUrl(district, icdId)
  );
  const snippet = data.snippet;
  if (!snippet) {
    throw new Error("TxDOT snapshot missing snippet");
  }
  return Buffer.from(snippet, "base64");
}
