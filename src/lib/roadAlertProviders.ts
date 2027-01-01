/**
 * Free public road-incident providers. Add a state by appending to ROAD_ALERT_PROVIDERS.
 * Keyed feeds stay dark until the matching env var is set.
 */

import {
  asFiniteNumber,
  cleanText,
  fetchJson,
  fetchWithTimeout,
} from "@/lib/cameras/fetch";
import {
  centroidOfGeometry,
  classifyKind,
  classifySeverity,
  clipText,
  pointInBounds,
  queryBounds,
  titleForKind,
  type QueryArea,
} from "@/lib/roadAlertGeo";
import type {
  RoadAlert,
  RoadAlertKind,
  RoadAlertProviderStatus,
} from "@/lib/roadAlertTypes";
import { parseThroughDateMs } from "@/lib/roadAlertExpiry";
import { boundsForState, statesIntersectingBounds } from "@/lib/usState";

export const ROAD_ALERT_USER_AGENT =
  "TrooperPing/1.0 (road alerts; +https://trooperping.com; support@trooperping.com)";

const PUBLIC_TDOT_KEY = "8d3b7a82635d476795c09b2c41facc60";
const PROVIDER_TTL_MS = 5 * 60 * 1000;
const FAIL_TTL_MS = 60 * 1000;

export type RawRoadAlert = Omit<RoadAlert, "distanceKm" | "alongRoute">;

export interface RoadAlertProvider {
  id: string;
  label: string;
  states: string[];
  needsKey: boolean;
  envVar: string | null;
  fetch: () => Promise<RawRoadAlert[]>;
}

interface ProviderCache {
  alerts: RawRoadAlert[];
  exp: number;
  error: string | null;
}

const providerCache = new Map<string, ProviderCache>();
const providerInflight = new Map<string, Promise<RawRoadAlert[]>>();

function envKey(name: string | null): string | null {
  if (!name) return null;
  const value = process.env[name]?.trim();
  return value ? value : null;
}

function tdotKey(): string {
  return process.env.TDOT_API_KEY?.trim() || PUBLIC_TDOT_KEY;
}

function alertId(source: string, id: string | number): string {
  return `${source}:${id}`;
}

function makeAlert(partial: {
  id: string;
  kind?: RoadAlertKind;
  title?: string;
  detail: string;
  road?: string | null;
  lat: number;
  lng: number;
  source: string;
  sourceUrl?: string | null;
  severe?: boolean;
  endsAt?: string | null;
}): RawRoadAlert | null {
  if (!Number.isFinite(partial.lat) || !Number.isFinite(partial.lng)) return null;
  const rawDetail = partial.detail || "";
  const detail = clipText(rawDetail, 180);
  if (!detail && !partial.title) return null;
  const kind = partial.kind || classifyKind(`${partial.title || ""} ${detail}`);
  const title = clipText(partial.title || titleForKind(kind), 48) || titleForKind(kind);
  const throughMs = parseThroughDateMs(rawDetail) ?? parseThroughDateMs(partial.title);
  return {
    id: partial.id,
    kind,
    severity: classifySeverity(kind, `${title} ${detail}`, partial.severe),
    title,
    detail: detail || title,
    road: partial.road ? clipText(partial.road, 40) : null,
    lat: partial.lat,
    lng: partial.lng,
    source: partial.source,
    sourceUrl: partial.sourceUrl || null,
    endsAt:
      partial.endsAt ||
      (throughMs != null ? new Date(throughMs).toISOString() : null),
  };
}

async function fetchJsonUa<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("User-Agent")) headers.set("User-Agent", ROAD_ALERT_USER_AGENT);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  return fetchJson<T>(url, { ...init, headers }, 12_000);
}

interface TdotLocation {
  midPoint?: { lat?: number; lng?: number };
  countyName?: string;
}

interface TdotEvent {
  id?: number | string;
  eventTypeName?: string;
  eventSubTypeDescription?: string;
  description?: string;
  hasClosure?: boolean;
  isSevere?: boolean;
  locations?: TdotLocation[];
  beginningDate?: string | null;
  endingDate?: string | null;
}

async function fetchTdotEndpoint(path: string): Promise<RawRoadAlert[]> {
  const data = await fetchJsonUa<TdotEvent[]>(
    `https://www.tdot.tn.gov/opendata/api/public/${path}`,
    { headers: { ApiKey: tdotKey() } }
  );
  if (!Array.isArray(data)) throw new Error(`TDOT ${path}: unexpected payload`);
  const out: RawRoadAlert[] = [];
  for (const row of data) {
    const loc = (row.locations || []).find(
      (item) =>
        Number.isFinite(item.midPoint?.lat) && Number.isFinite(item.midPoint?.lng)
    );
    const lat = Number(loc?.midPoint?.lat);
    const lng = Number(loc?.midPoint?.lng);
    const detail =
      cleanText(row.description) ||
      cleanText(row.eventSubTypeDescription) ||
      cleanText(row.eventTypeName) ||
      "";
    const kind = classifyKind(
      `${row.eventTypeName || ""} ${row.eventSubTypeDescription || ""} ${detail}`
    );
    const closedHard =
      /\b(all lanes closed|road closed|bridge closed|closed to traffic)\b/i.test(
        detail
      );
    const alert = makeAlert({
      id: alertId("tn", `${path}-${row.id ?? out.length}`),
      kind: closedHard ? "closure" : kind,
      detail,
      road: loc?.countyName ? `${loc.countyName} County` : null,
      lat,
      lng,
      source: "TDOT SmartWay",
      sourceUrl: "https://smartway.tn.gov/",
      severe: Boolean(row.isSevere || row.hasClosure),
      endsAt: row.endingDate || null,
    });
    if (alert) out.push(alert);
  }
  return out;
}

async function fetchTennesseeAlerts(): Promise<RawRoadAlert[]> {
  const paths = [
    "RoadwayIncidents",
    "RoadwayOperations",
    "RoadwayWeather",
    "RoadwaySevereImpact",
  ];
  const batches = await Promise.all(
    paths.map(async (path) => {
      try {
        return await fetchTdotEndpoint(path);
      } catch {
        return [] as RawRoadAlert[];
      }
    })
  );
  const merged = batches.flat();
  if (merged.length === 0) {
    throw new Error("TDOT SmartWay feeds returned no events");
  }
  return merged;
}

interface WzdxFeature {
  id?: string | number;
  geometry?: { type?: string; coordinates?: unknown };
  properties?: {
    core_details?: {
      event_type?: string;
      road_names?: string[];
      name?: string;
      description?: string;
    };
    start_date?: string;
    end_date?: string;
    vehicle_impact?: string;
    road_names?: string[];
    name?: string;
    description?: string;
  };
}

function wzdxActive(start?: string, end?: string): boolean {
  const now = Date.now();
  if (end) {
    const endMs = Date.parse(end);
    if (Number.isFinite(endMs) && endMs < now - 60 * 60 * 1000) return false;
  }
  if (start) {
    const startMs = Date.parse(start);
    if (Number.isFinite(startMs) && startMs > now + 12 * 60 * 60 * 1000) {
      return false;
    }
  }
  return true;
}

async function fetchWzdxFeed(
  url: string,
  source: string,
  sourceUrl: string,
  idPrefix: string
): Promise<RawRoadAlert[]> {
  const res = await fetchWithTimeout(
    url,
    {
      headers: {
        "User-Agent": ROAD_ALERT_USER_AGENT,
        Accept: "application/json, application/geo+json",
      },
    },
    15_000
  );
  if (!res.ok) throw new Error(`${source} WZDx HTTP ${res.status}`);
  const data = (await res.json()) as { features?: WzdxFeature[] };
  const features = Array.isArray(data.features) ? data.features : [];
  const out: RawRoadAlert[] = [];
  for (const feature of features) {
    const props = feature.properties || {};
    const core = props.core_details || {};
    if (!wzdxActive(props.start_date, props.end_date)) continue;
    const point = centroidOfGeometry(feature.geometry || null);
    if (!point) continue;
    const road =
      cleanText(core.road_names?.[0]) ||
      cleanText(props.road_names?.[0]) ||
      null;
    const detail =
      cleanText(core.description) ||
      cleanText(core.name) ||
      cleanText(props.description) ||
      cleanText(props.name) ||
      "Road work";
    const impact = `${props.vehicle_impact || ""} ${detail}`.toLowerCase();
    const closed = /\b(all-lanes-closed|all lanes closed|road closed)\b/.test(
      impact
    );
    const alert = makeAlert({
      id: alertId(idPrefix, String(feature.id ?? `${point.lat},${point.lng}`)),
      kind: closed ? "closure" : "construction",
      detail,
      road,
      lat: point.lat,
      lng: point.lng,
      source,
      sourceUrl,
      severe: closed,
      endsAt: props.end_date || null,
    });
    if (alert) out.push(alert);
  }
  return out;
}

async function fetchMsIncidents(): Promise<RawRoadAlert[]> {
  const res = await fetchWithTimeout(
    "https://www.mdottraffic.com/Default.aspx/LoadIncidentData",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Requested-With": "XMLHttpRequest",
        Accept: "application/json, text/javascript, */*; q=0.01",
        Origin: "https://www.mdottraffic.com",
        Referer: "https://www.mdottraffic.com/",
        "User-Agent": ROAD_ALERT_USER_AGENT,
      },
      body: "{}",
    },
    10_000
  );
  if (!res.ok) throw new Error(`MDOT incidents HTTP ${res.status}`);
  const data = (await res.json()) as { d?: Array<Record<string, unknown>> };
  const rows = Array.isArray(data.d) ? data.d : [];
  const out: RawRoadAlert[] = [];
  for (const row of rows) {
    const lat = asFiniteNumber(row.lat ?? row.latitude);
    const lng = asFiniteNumber(row.lon ?? row.lng ?? row.longitude);
    if (lat == null || lng == null) continue;
    const detail =
      cleanText(row.tooltip) ||
      cleanText(row.description) ||
      cleanText(row.name) ||
      "Traffic incident";
    const alert = makeAlert({
      id: alertId("ms-inc", String(row.markerid || row.id || `${lat},${lng}`)),
      detail,
      lat,
      lng,
      source: "MDOT Traffic",
      sourceUrl: "https://www.mdottraffic.com/",
    });
    if (alert) out.push(alert);
  }
  return out;
}

async function fetchMississippiAlerts(): Promise<RawRoadAlert[]> {
  const work = await fetchWzdxFeed(
    "https://api.mdottraffic.com/prod/v3/data/wzdx",
    "MDOT Traffic",
    "https://www.mdottraffic.com/",
    "ms-wzdx"
  );
  let incidents: RawRoadAlert[] = [];
  try {
    incidents = await fetchMsIncidents();
  } catch {
    incidents = [];
  }
  return [...incidents, ...work];
}

interface GeoJsonFeature {
  id?: string | number;
  geometry?: { type?: string; coordinates?: unknown };
  properties?: Record<string, unknown>;
}

async function fetchArGeoJson(
  file: string,
  kind: RoadAlertKind,
  source: string
): Promise<RawRoadAlert[]> {
  const data = await fetchJsonUa<{ features?: GeoJsonFeature[] }>(
    `https://layers.idrivearkansas.com/${file}`
  );
  const features = Array.isArray(data.features) ? data.features : [];
  const out: RawRoadAlert[] = [];
  for (const feature of features) {
    const point = centroidOfGeometry(feature.geometry || null);
    if (!point) continue;
    const props = feature.properties || {};
    const route = cleanText(props.route) || cleanText(props.route_num);
    const county = cleanText(props.county_name) || cleanText(props.county_nam);
    const detail =
      cleanText(props.description) ||
      cleanText(props.project_de) ||
      cleanText(props.job_name) ||
      cleanText(props.reason_name) ||
      cleanText(props.trvl_impct) ||
      "Arkansas road event";
    const road = [route ? `Hwy ${route}` : null, county]
      .filter(Boolean)
      .join(" · ");
    const alert = makeAlert({
      id: alertId(
        "ar",
        String(props.gid || props.job_number || feature.id || `${file}-${point.lat}`)
      ),
      kind,
      detail,
      road: road || null,
      lat: point.lat,
      lng: point.lng,
      source,
      sourceUrl: "https://www.idrivearkansas.com/",
      severe: kind === "closure",
    });
    if (alert) out.push(alert);
  }
  return out;
}

async function fetchArkansasAlerts(): Promise<RawRoadAlert[]> {
  const batches = await Promise.all([
    fetchArGeoJson("closures_points.geojson", "closure", "IDriveArkansas"),
    fetchArGeoJson("laneclosures_points.geojson", "construction", "IDriveArkansas"),
    fetchArGeoJson("construction_point.geojson", "construction", "IDriveArkansas"),
    fetchArGeoJson("border_incident_points.geojson", "incident", "IDriveArkansas"),
  ]);
  return batches.flat();
}

interface AlgoEvent {
  id?: number | string;
  type?: string;
  title?: string;
  subTitle?: string;
  description?: string;
  active?: boolean;
  startLocation?: { latitude?: number; longitude?: number; displayRouteDesignator?: string };
}

async function fetchAlabamaAlerts(): Promise<RawRoadAlert[]> {
  const data = await fetchJsonUa<AlgoEvent[]>(
    "https://api.algotraffic.com/v4.0/TrafficEvents"
  );
  if (!Array.isArray(data)) throw new Error("ALGO events: unexpected payload");
  const out: RawRoadAlert[] = [];
  for (const row of data) {
    if (row.active === false) continue;
    const lat = asFiniteNumber(row.startLocation?.latitude);
    const lng = asFiniteNumber(row.startLocation?.longitude);
    if (lat == null || lng == null) continue;
    const detail =
      cleanText(row.description) ||
      cleanText(row.subTitle) ||
      cleanText(row.title) ||
      "Alabama traffic event";
    const kind = classifyKind(`${row.type || ""} ${row.title || ""} ${detail}`);
    const alert = makeAlert({
      id: alertId("al", String(row.id ?? `${lat},${lng}`)),
      kind: row.type === "Crash" ? "crash" : kind,
      title: cleanText(row.title) || undefined,
      detail,
      road: cleanText(row.startLocation?.displayRouteDesignator),
      lat,
      lng,
      source: "ALGO Traffic",
      sourceUrl: "https://www.algotraffic.com/",
    });
    if (alert) out.push(alert);
  }
  return out;
}

interface ChartEvent {
  id?: string;
  lat?: number;
  lon?: number;
  name?: string;
  description?: string;
  incidentType?: string;
  closed?: boolean;
}

async function fetchMarylandAlerts(): Promise<RawRoadAlert[]> {
  const data = await fetchJsonUa<{ data?: ChartEvent[] }>(
    "https://chartexp1.sha.maryland.gov/CHARTExportClientService/getEventMapDataJSON.do"
  );
  const rows = Array.isArray(data.data) ? data.data : [];
  const out: RawRoadAlert[] = [];
  for (const row of rows) {
    const lat = asFiniteNumber(row.lat);
    const lng = asFiniteNumber(row.lon);
    if (lat == null || lng == null) continue;
    const detail =
      cleanText(row.description) || cleanText(row.name) || "Maryland traffic event";
    const alert = makeAlert({
      id: alertId("md", String(row.id ?? `${lat},${lng}`)),
      kind: row.closed ? "closure" : classifyKind(`${row.incidentType || ""} ${detail}`),
      detail,
      lat,
      lng,
      source: "Maryland CHART",
      sourceUrl: "https://chart.maryland.gov/",
      severe: Boolean(row.closed),
    });
    if (alert) out.push(alert);
  }
  return out;
}

const GRAPHQL_QUERY = `
query MapFeatures($input: MapFeaturesArgs!) {
  mapFeaturesQuery(input: $input) {
    mapFeatures { uri title tooltip bbox __typename }
  }
}
`;

async function fetchGraphqlEvents(
  origin: string,
  state: string,
  slugs: string[],
  source: string
): Promise<RawRoadAlert[]> {
  const bounds = boundsForState(state);
  if (!bounds) return [];
  const payload = {
    query: GRAPHQL_QUERY,
    variables: {
      input: {
        north: bounds.maxLat + 0.3,
        south: bounds.minLat - 0.3,
        east: bounds.maxLng + 0.3,
        west: bounds.minLng - 0.3,
        zoom: 8,
        layerSlugs: slugs,
      },
    },
  };
  const data = await fetchJsonUa<{
    data?: {
      mapFeaturesQuery?: {
        mapFeatures?: Array<{
          uri?: string;
          title?: string;
          tooltip?: string;
          bbox?: number[];
        }>;
      };
    };
    errors?: { message?: string }[];
  }>(`${origin}/api/graphql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      Referer: `${origin}/`,
    },
    body: JSON.stringify(payload),
  });
  if (data.errors?.length) {
    throw new Error(data.errors[0]?.message || "GraphQL event query failed");
  }
  const features = data.data?.mapFeaturesQuery?.mapFeatures || [];
  const out: RawRoadAlert[] = [];
  for (const feature of features) {
    const bbox = feature.bbox || [];
    const lng = asFiniteNumber(bbox[0]);
    const lat = asFiniteNumber(bbox[1]);
    if (lat == null || lng == null) continue;
    const detail =
      cleanText(feature.tooltip) || cleanText(feature.title) || "Traffic event";
    const alert = makeAlert({
      id: alertId(state.toLowerCase(), feature.uri || `${lat},${lng}`),
      detail,
      lat,
      lng,
      source,
      sourceUrl: `${origin}/`,
    });
    if (alert) out.push(alert);
  }
  return out;
}

interface IbiEvent {
  ID?: string | number;
  Id?: string | number;
  Latitude?: number;
  Longitude?: number;
  RoadwayName?: string;
  Description?: string;
  EventType?: string;
  EventSubType?: string;
  IsFullClosure?: boolean;
}

async function fetchIbiKeyedEvents(
  host: string,
  key: string,
  source: string,
  prefix: string
): Promise<RawRoadAlert[]> {
  const url = `${host.replace(/\/$/, "")}/api/v2/get/event?key=${encodeURIComponent(
    key
  )}&format=json`;
  const data = await fetchJsonUa<IbiEvent[] | { event?: IbiEvent[] }>(url);
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(data.event)
      ? data.event
      : [];
  const out: RawRoadAlert[] = [];
  for (const row of rows) {
    const lat = asFiniteNumber(row.Latitude);
    const lng = asFiniteNumber(row.Longitude);
    if (lat == null || lng == null) continue;
    const detail =
      cleanText(row.Description) ||
      cleanText(row.EventSubType) ||
      cleanText(row.EventType) ||
      "Traffic event";
    const alert = makeAlert({
      id: alertId(prefix, String(row.ID ?? row.Id ?? `${lat},${lng}`)),
      kind: row.IsFullClosure
        ? "closure"
        : classifyKind(`${row.EventType || ""} ${row.EventSubType || ""} ${detail}`),
      detail,
      road: cleanText(row.RoadwayName),
      lat,
      lng,
      source,
      sourceUrl: `${host.replace(/\/$/, "")}/`,
      severe: Boolean(row.IsFullClosure),
    });
    if (alert) out.push(alert);
  }
  return out;
}

function wzdxProvider(
  id: string,
  label: string,
  states: string[],
  url: string,
  sourceUrl: string
): RoadAlertProvider {
  return {
    id,
    label,
    states,
    needsKey: false,
    envVar: null,
    fetch: () => fetchWzdxFeed(url, label, sourceUrl, id),
  };
}

function ibiProvider(
  id: string,
  label: string,
  state: string,
  host: string,
  envVar: string
): RoadAlertProvider {
  return {
    id,
    label,
    states: [state],
    needsKey: true,
    envVar,
    fetch: async () => {
      const key = envKey(envVar);
      if (!key) return [];
      return fetchIbiKeyedEvents(host, key, label, id);
    },
  };
}

export const ROAD_ALERT_PROVIDERS: RoadAlertProvider[] = [
  {
    id: "tn-smartway",
    label: "TDOT SmartWay",
    states: ["TN"],
    needsKey: false,
    envVar: "TDOT_API_KEY",
    fetch: fetchTennesseeAlerts,
  },
  {
    id: "ms-mdot",
    label: "MDOT Traffic",
    states: ["MS"],
    needsKey: false,
    envVar: null,
    fetch: fetchMississippiAlerts,
  },
  {
    id: "ar-idrive",
    label: "IDriveArkansas",
    states: ["AR"],
    needsKey: false,
    envVar: null,
    fetch: fetchArkansasAlerts,
  },
  {
    id: "al-algo",
    label: "ALGO Traffic",
    states: ["AL"],
    needsKey: false,
    envVar: null,
    fetch: fetchAlabamaAlerts,
  },
  {
    id: "md-chart",
    label: "Maryland CHART",
    states: ["MD"],
    needsKey: false,
    envVar: null,
    fetch: fetchMarylandAlerts,
  },
  {
    id: "in-511",
    label: "Indiana 511",
    states: ["IN"],
    needsKey: false,
    envVar: null,
    fetch: () =>
      fetchGraphqlEvents(
        "https://511in.org",
        "IN",
        ["incidents", "construction"],
        "Indiana 511"
      ),
  },
  {
    id: "ks-kandrive",
    label: "KanDrive",
    states: ["KS"],
    needsKey: false,
    envVar: null,
    fetch: () =>
      fetchGraphqlEvents(
        "https://www.kandrive.gov",
        "KS",
        ["roadReports"],
        "KanDrive"
      ),
  },
  {
    id: "ne-511",
    label: "Nebraska 511",
    states: ["NE"],
    needsKey: false,
    envVar: null,
    fetch: () =>
      fetchGraphqlEvents(
        "https://new.511.nebraska.gov",
        "NE",
        ["roadReports"],
        "Nebraska 511"
      ),
  },
  wzdxProvider(
    "in-wzdx",
    "Indiana WZDx",
    ["IN"],
    "https://in.carsprogram.org/carsapi_v1/api/wzdx",
    "https://511in.org/"
  ),
  wzdxProvider(
    "ks-wzdx",
    "Kansas WZDx",
    ["KS"],
    "https://kscars.kandrive.gov/carsapi_v1/api/wzdx",
    "https://www.kandrive.gov/"
  ),
  wzdxProvider(
    "fl-wzdx",
    "Florida WZDx",
    ["FL"],
    "https://api.depot.fdot.gov/wzdx-latest",
    "https://fl511.com/"
  ),
  wzdxProvider(
    "ga-wzdx",
    "Georgia WZDx",
    ["GA"],
    "https://us-datacloud.one.network/wzdxopenfeed?app_key=c4090b04-26de-c9ee-873b2bd9a38c",
    "https://511ga.org/"
  ),
  wzdxProvider(
    "mo-wzdx",
    "Missouri WZDx",
    ["MO"],
    "https://traveler.modot.org/timconfig/feed/desktop/mo_wzdx.json",
    "https://traveler.modot.org/"
  ),
  wzdxProvider(
    "wa-wzdx",
    "WSDOT WZDx",
    ["WA"],
    "https://wzdx.wsdot.wa.gov/api/v4/WorkZoneFeed",
    "https://wsdot.com/travel/real-time/"
  ),
  wzdxProvider(
    "ia-wzdx",
    "Iowa WZDx",
    ["IA"],
    "https://iowa-atms.cloud-q-free.com/api/rest/dataprism/wzdx/wzdxfeed",
    "https://www.511ia.org/"
  ),
  wzdxProvider(
    "ky-wzdx",
    "Kentucky WZDx",
    ["KY"],
    "https://storage.googleapis.com/kytc-its-2020-openrecords/public/feeds/WZDx/kytc_wzdx_v4.1.geojson",
    "https://goky.ky.gov/"
  ),
  wzdxProvider(
    "wi-wzdx",
    "Wisconsin WZDx",
    ["WI"],
    "https://511wi.gov/api/wzdx",
    "https://511wi.gov/"
  ),
  wzdxProvider(
    "id-wzdx",
    "Idaho WZDx",
    ["ID"],
    "https://511.idaho.gov/api/wzdx",
    "https://511.idaho.gov/"
  ),
  wzdxProvider(
    "mn-wzdx",
    "Minnesota WZDx",
    ["MN"],
    "https://mn.carsprogram.org/carsapi_v1/api/wzdx",
    "https://511mn.org/"
  ),
  wzdxProvider(
    "az-wzdx",
    "Arizona WZDx",
    ["AZ"],
    "https://wzdxapi.aztech.org/construction",
    "https://az511.gov/"
  ),
  wzdxProvider(
    "ok-wzdx",
    "Oklahoma WZDx",
    ["OK"],
    "https://oktraffic.org/api/Geojsons/workzones?&access_token=feOPynfHRJ5sdx8tf3IN5yOsGz89TAU",
    "https://oktraffic.org/"
  ),
  wzdxProvider(
    "md-wzdx",
    "Maryland WZDx",
    ["MD"],
    "https://filter.ritis.org/wzdx_v4.1/mdot.geojson",
    "https://chart.maryland.gov/"
  ),
  wzdxProvider(
    "la-wzdx",
    "Louisiana WZDx",
    ["LA"],
    "https://wzdx.e-dot.com/la_dot_d_feed_wzdx_v4.1.geojson",
    "https://www.511la.org/"
  ),
  wzdxProvider(
    "de-wzdx",
    "Delaware WZDx",
    ["DE"],
    "https://wzdx.e-dot.com/del_dot_feed_wzdx_v4.1.geojson",
    "https://deldot.gov/"
  ),
  wzdxProvider(
    "nd-wzdx",
    "North Dakota WZDx",
    ["ND"],
    "https://travelfiles.dot.nd.gov/geojson_nc/wzdx_geojson.json",
    "https://www.dot.nd.gov/"
  ),
  wzdxProvider(
    "sd-wzdx",
    "South Dakota WZDx",
    ["SD"],
    "https://sd.cdn.iteris-atis.com/wzdx/sd_wzdx_v1.geojson",
    "https://sd511.org/"
  ),
  wzdxProvider(
    "nj-wzdx",
    "New Jersey WZDx",
    ["NJ"],
    "https://smartworkzones.njit.edu/nj/wzdx",
    "https://511nj.org/"
  ),
  wzdxProvider(
    "ne-compass-wzdx",
    "New England Compass WZDx",
    ["ME", "NH", "VT"],
    "https://api.dx.ne-compass.com/wzdx-latest/",
    "https://newengland511.org/"
  ),
  ibiProvider("ga-511", "511GA", "GA", "https://511ga.org", "GA_511_API_KEY"),
  ibiProvider("fl-511", "FL511", "FL", "https://fl511.com", "FL_511_API_KEY"),
  ibiProvider("az-511", "AZ511", "AZ", "https://az511.gov", "AZ_511_API_KEY"),
  ibiProvider("id-511", "511 Idaho", "ID", "https://511.idaho.gov", "ID_511_API_KEY"),
  ibiProvider("nv-511", "NV Roads", "NV", "https://www.nvroads.com", "NV_511_API_KEY"),
  ibiProvider("pa-511", "511PA", "PA", "https://www.511pa.com", "PA_511_API_KEY"),
  ibiProvider("wi-511", "511WI", "WI", "https://511wi.gov", "WI_511_API_KEY"),
  ibiProvider("ct-511", "CTroads", "CT", "https://ctroads.org", "CT_511_API_KEY"),
  ibiProvider(
    "ut-511",
    "UDOT Traffic",
    "UT",
    "https://www.udottraffic.utah.gov",
    "UT_511_API_KEY"
  ),
  ibiProvider(
    "ak-511",
    "511 Alaska",
    "AK",
    "https://511.alaska.gov",
    "AK_511_API_KEY"
  ),
];

export function providerListPublic(): Array<{
  id: string;
  label: string;
  states: string[];
  needsKey: boolean;
  envVar: string | null;
  enabled: boolean;
}> {
  return ROAD_ALERT_PROVIDERS.map((provider) => ({
    id: provider.id,
    label: provider.label,
    states: provider.states,
    needsKey: provider.needsKey,
    envVar: provider.envVar,
    enabled: !provider.needsKey || Boolean(envKey(provider.envVar)),
  }));
}

function providersForArea(area: QueryArea): RoadAlertProvider[] {
  const nearby = new Set(statesIntersectingBounds(queryBounds(area), 0.55));
  return ROAD_ALERT_PROVIDERS.filter((provider) =>
    provider.states.some((state) => nearby.has(state))
  );
}

async function loadProvider(provider: RoadAlertProvider): Promise<{
  alerts: RawRoadAlert[];
  status: RoadAlertProviderStatus;
}> {
  const skipped = provider.needsKey && !envKey(provider.envVar);
  if (skipped) {
    return {
      alerts: [],
      status: {
        id: provider.id,
        label: provider.label,
        states: provider.states,
        needsKey: true,
        envVar: provider.envVar,
        skipped: true,
        ok: true,
        count: 0,
        error: null,
      },
    };
  }

  const cached = providerCache.get(provider.id);
  if (cached && cached.exp > Date.now()) {
    return {
      alerts: cached.alerts,
      status: {
        id: provider.id,
        label: provider.label,
        states: provider.states,
        needsKey: provider.needsKey,
        envVar: provider.envVar,
        skipped: false,
        ok: cached.error == null,
        count: cached.alerts.length,
        error: cached.error,
      },
    };
  }

  const pending = providerInflight.get(provider.id);
  const job =
    pending ||
    provider.fetch().finally(() => {
      providerInflight.delete(provider.id);
    });
  if (!pending) providerInflight.set(provider.id, job);

  try {
    const alerts = await job;
    providerCache.set(provider.id, {
      alerts,
      exp: Date.now() + PROVIDER_TTL_MS,
      error: null,
    });
    return {
      alerts,
      status: {
        id: provider.id,
        label: provider.label,
        states: provider.states,
        needsKey: provider.needsKey,
        envVar: provider.envVar,
        skipped: false,
        ok: true,
        count: alerts.length,
        error: null,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "fetch failed";
    providerCache.set(provider.id, {
      alerts: cached?.alerts || [],
      exp: Date.now() + FAIL_TTL_MS,
      error: message,
    });
    return {
      alerts: cached?.alerts || [],
      status: {
        id: provider.id,
        label: provider.label,
        states: provider.states,
        needsKey: provider.needsKey,
        envVar: provider.envVar,
        skipped: false,
        ok: false,
        count: cached?.alerts.length || 0,
        error: message,
      },
    };
  }
}

export async function fetchProviderAlerts(area: QueryArea): Promise<{
  alerts: RawRoadAlert[];
  providers: RoadAlertProviderStatus[];
}> {
  const selected = providersForArea(area);
  const results = await Promise.all(selected.map((provider) => loadProvider(provider)));
  const bounds = queryBounds(area);
  const alerts: RawRoadAlert[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    for (const alert of result.alerts) {
      if (!pointInBounds(alert.lat, alert.lng, bounds, 0.6)) continue;
      if (seen.has(alert.id)) continue;
      seen.add(alert.id);
      alerts.push(alert);
    }
  }
  return { alerts, providers: results.map((result) => result.status) };
}

export async function probeProviders(): Promise<RoadAlertProviderStatus[]> {
  const area: QueryArea = {
    lat: 35.15,
    lng: -90.05,
    destLat: null,
    destLng: null,
    route: [],
  };
  const { providers } = await fetchProviderAlerts(area);
  return providers;
}
