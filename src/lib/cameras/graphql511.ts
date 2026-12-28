import { Camera, CameraState, STATE_BOUNDS, STATE_CREDITS } from "./types";
import { asFiniteNumber, cleanText, fetchJson } from "./fetch";

interface GraphqlView {
  uri?: string;
  title?: string;
  url?: string | null;
  sources?: { type?: string; src?: string }[];
}

interface GraphqlFeature {
  uri?: string;
  title?: string;
  tooltip?: string;
  bbox?: number[];
  __typename?: string;
  views?: GraphqlView[];
}

interface GraphqlResponse {
  data?: { mapFeaturesQuery?: { mapFeatures?: GraphqlFeature[] } };
  errors?: { message?: string }[];
}

const MAP_QUERY = `
query MapFeatures($input: MapFeaturesArgs!) {
  mapFeaturesQuery(input: $input) {
    mapFeatures {
      uri
      title
      tooltip
      bbox
      __typename
      views {
        uri
        title
        ... on CameraView {
          url
          sources { type src }
        }
      }
    }
  }
}
`;

function cameraCoords(
  feature: GraphqlFeature
): { lat: number; lng: number } | null {
  const bbox = feature.bbox;
  if (bbox && bbox.length >= 2) {
    const lng = asFiniteNumber(bbox[0]);
    const lat = asFiniteNumber(bbox[1]);
    if (lat != null && lng != null) return { lat, lng };
  }
  return null;
}

function hlsFromView(view: GraphqlView | undefined): string | null {
  const src = view?.sources?.find(
    (s) =>
      (s.type || "").includes("mpegURL") ||
      (s.src || "").includes(".m3u8")
  )?.src;
  return src || null;
}

export async function fetchGraphql511Cameras(opts: {
  origin: string;
  state: CameraState;
}): Promise<Camera[]> {
  const bounds = STATE_BOUNDS[opts.state];
  const payload = {
    query: MAP_QUERY,
    variables: {
      input: {
        north: bounds.maxLat + 0.4,
        south: bounds.minLat - 0.4,
        east: bounds.maxLng + 0.4,
        west: bounds.minLng - 0.4,
        zoom: 14,
        layerSlugs: ["normalCameras"],
      },
    },
  };
  const data = await fetchJson<GraphqlResponse>(`${opts.origin}/api/graphql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Origin: opts.origin,
      Referer: `${opts.origin}/`,
    },
    body: JSON.stringify(payload),
  });
  if (data.errors?.length) {
    throw new Error(data.errors[0]?.message || "GraphQL camera query failed");
  }
  const features = data.data?.mapFeaturesQuery?.mapFeatures || [];
  const credit = STATE_CREDITS[opts.state];
  const prefix = opts.state.toLowerCase();
  const out: Camera[] = [];

  for (const feature of features) {
    if (feature.__typename && feature.__typename !== "Camera") continue;
    const point = cameraCoords(feature);
    if (!point) continue;
    const views = feature.views?.length ? feature.views : [undefined];
    for (const view of views) {
      const viewId = (view?.uri || feature.uri || "").replace(/[^\w.-]+/g, "-");
      if (!viewId) continue;
      const snapshotUrl = view?.url || null;
      out.push({
        id: `${prefix}-${viewId}`,
        state: opts.state,
        name:
          cleanText(view?.title) ||
          cleanText(feature.title) ||
          cleanText(feature.tooltip) ||
          `${opts.state} camera`,
        lat: point.lat,
        lng: point.lng,
        snapshotUrl,
        videoUrl: hlsFromView(view),
        credit,
        sourceUrl: `${opts.origin}/`,
      });
    }
  }
  return out;
}
