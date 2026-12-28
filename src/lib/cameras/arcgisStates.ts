import {
  attrString,
  featureLatLng,
  fetchArcgisFeatures,
  ArcgisFeature,
} from "./arcgis";
import { cleanText, encodeUrlSpaces } from "./fetch";
import { maybeProxySnapshotUrl } from "./proxyAllowlist";
import { Camera, CameraState, STATE_CREDITS } from "./types";

interface ArcgisStateConfig {
  state: CameraState;
  queryUrl: string;
  pageSize?: number;
  map: (feature: ArcgisFeature) => Omit<Camera, "state" | "credit"> | null;
}

function cam(
  state: CameraState,
  partial: Omit<Camera, "state" | "credit"> | null
): Camera | null {
  if (!partial) return null;
  return { ...partial, state, credit: STATE_CREDITS[state] };
}

const CONFIGS: ArcgisStateConfig[] = [
  {
    state: "CA",
    queryUrl:
      "https://gisdata.dot.ca.gov/arcgis/rest/services/CHhighway/CCTV/FeatureServer/0/query?where=inService%3D%27true%27&outFields=*&outSR=4326&f=json",
    pageSize: 1000,
    map: (f) => {
      const point = featureLatLng(f);
      const attrs = f.attributes;
      if (!point || !attrs) return null;
      const id = attrString(attrs, "OBJECTID", "index_", "index");
      if (!id) return null;
      const stream = attrString(attrs, "streamingVideoURL");
      return {
        id: `ca-${id}`,
        name: attrString(attrs, "locationName") || `CA camera ${id}`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl: attrString(attrs, "currentImageURL"),
        videoUrl: stream,
      };
    },
  },
  {
    state: "HI",
    queryUrl:
      "https://services.arcgis.com/6I1ysurtNWNxkuwd/arcgis/rest/services/HawaiiTrafficCameras/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
    map: (f) => {
      const point = featureLatLng(f);
      const attrs = f.attributes;
      if (!point || !attrs) return null;
      const id = attrString(attrs, "OBJECTID", "FID");
      if (!id) return null;
      return {
        id: `hi-${id}`,
        name: attrString(attrs, "Camera_Description") || `HI camera ${id}`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl: maybeProxySnapshotUrl(attrString(attrs, "URL")),
        videoUrl: null,
      };
    },
  },
  {
    state: "IA",
    queryUrl:
      "https://services.arcgis.com/8lRhdTsQyJpO52F1/arcgis/rest/services/Traffic_Cameras_View/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
    pageSize: 1000,
    map: (f) => {
      const point = featureLatLng(f);
      const attrs = f.attributes;
      if (!point || !attrs) return null;
      const id = attrString(attrs, "FID", "COMMON_ID", "device_id");
      if (!id) return null;
      return {
        id: `ia-${id}`,
        name: attrString(attrs, "ImageName", "Desc_") || `IA camera ${id}`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl: attrString(attrs, "ImageURL"),
        videoUrl: attrString(attrs, "VideoURL"),
      };
    },
  },
  {
    state: "IL",
    queryUrl:
      "https://services2.arcgis.com/aIrBD8yn1TDTEXoz/arcgis/rest/services/TrafficCamerasTM_Public/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
    pageSize: 1000,
    map: (f) => {
      const point = featureLatLng(f);
      const attrs = f.attributes;
      if (!point || !attrs) return null;
      const id = attrString(attrs, "OBJECTID");
      if (!id) return null;
      return {
        id: `il-${id}`,
        name: attrString(attrs, "CameraLocation") || `IL camera ${id}`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl: attrString(attrs, "SnapShot"),
        videoUrl: null,
      };
    },
  },
  {
    state: "LA",
    queryUrl:
      "https://services1.arcgis.com/fXHQyq63u0UsTeSM/arcgis/rest/services/DOTD_Traffic_Cameras/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
    map: (f) => {
      const point = featureLatLng(f);
      const attrs = f.attributes;
      if (!point || !attrs) return null;
      const id = attrString(attrs, "OBJECTID", "Id");
      if (!id) return null;
      return {
        id: `la-${id}`,
        name:
          attrString(attrs, "Name", "Description") || `LA camera ${id}`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl: attrString(attrs, "Url"),
        videoUrl: attrString(attrs, "VideoUrl"),
      };
    },
  },
  {
    state: "NC",
    queryUrl:
      "https://services.arcgis.com/NuWFvHYDMVmmxMeM/arcgis/rest/services/NCDOT_Cameras/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
    pageSize: 1000,
    map: (f) => {
      const point = featureLatLng(f);
      const attrs = f.attributes;
      if (!point || !attrs) return null;
      const id = attrString(attrs, "CameraId", "OBJECTID");
      if (!id) return null;
      return {
        id: `nc-${id}`,
        name:
          attrString(attrs, "LocationName", "Location", "Description") ||
          `NC camera ${id}`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl: attrString(attrs, "ImageUrl"),
        videoUrl: null,
      };
    },
  },
  {
    state: "ND",
    queryUrl:
      "https://gis.dot.nd.gov/arcgis/rest/services/external/rcrs_dynamic/MapServer/5/query?where=1%3D1&outFields=*&outSR=4326&f=json",
    map: (f) => {
      const point = featureLatLng(f);
      const attrs = f.attributes;
      if (!point || !attrs) return null;
      const id = attrString(attrs, "OBJECTID");
      if (!id) return null;
      return {
        id: `nd-${id}`,
        name: attrString(attrs, "Description") || `ND camera ${id}`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl: attrString(attrs, "FullPath"),
        videoUrl: null,
      };
    },
  },
  {
    state: "OR",
    queryUrl:
      "https://services.arcgis.com/uUvqNMGPm7axC2dD/arcgis/rest/services/TripCheck_Cameras/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
    pageSize: 1000,
    map: (f) => {
      const point = featureLatLng(f);
      const attrs = f.attributes;
      if (!point || !attrs) return null;
      const id = attrString(attrs, "attributes_cameraId", "ObjectId");
      if (!id) return null;
      const raw = attrString(attrs, "attributes_filename");
      return {
        id: `or-${id}`,
        name: attrString(attrs, "attributes_title") || `OR camera ${id}`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl: raw ? encodeUrlSpaces(raw) : null,
        videoUrl: null,
      };
    },
  },
  {
    state: "WA",
    queryUrl:
      "https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/TravelInfoCamerasWeather/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
    pageSize: 1000,
    map: (f) => {
      const point = featureLatLng(f);
      const attrs = f.attributes;
      if (!point || !attrs) return null;
      const id = attrString(attrs, "CameraID", "OBJECTID");
      if (!id) return null;
      const snap = attrString(attrs, "ImageURL");
      return {
        id: `wa-${id}`,
        name: attrString(attrs, "CameraTitle") || `WA camera ${id}`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl: snap ? encodeUrlSpaces(snap) : null,
        videoUrl: null,
      };
    },
  },
];

const CONFIG_BY_STATE = new Map(CONFIGS.map((c) => [c.state, c]));

export const ARCGIS_CAMERA_STATES = CONFIGS.map((c) => c.state);

export async function fetchArcgisStateCameras(
  state: CameraState
): Promise<Camera[]> {
  const config = CONFIG_BY_STATE.get(state);
  if (!config) {
    throw new Error(`No ArcGIS camera adapter for ${state}`);
  }
  const features = await fetchArcgisFeatures(config.queryUrl, config.pageSize);
  const out: Camera[] = [];
  for (const feature of features) {
    const mapped = cam(state, config.map(feature));
    if (!mapped) continue;
    if (!cleanText(mapped.name)) continue;
    out.push(mapped);
  }
  return out;
}
