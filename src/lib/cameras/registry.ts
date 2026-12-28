import { fetchAlabamaCameras } from "./alabama";
import { fetchArcgisStateCameras } from "./arcgisStates";
import { fetchDelawareCameras } from "./delaware";
import { fetchGraphql511Cameras } from "./graphql511";
import { fetchIbi511Cameras } from "./ibi511";
import { fetchMarylandCameras } from "./maryland";
import { fetchMichiganCameras } from "./michigan";
import { fetchMississippiCameras } from "./mississippi";
import { fetchMissouriCameras } from "./missouri";
import { fetchNewMexicoCameras } from "./newmexico";
import { fetchTennesseeCameras } from "./tennessee";
import { fetchTexasCameras } from "./texas";
import { Camera, CameraState, SUPPORTED_CAMERA_STATES } from "./types";

export type CameraAdapter = () => Promise<Camera[]>;

export const CAMERA_ADAPTERS: Record<CameraState, CameraAdapter> = {
  TN: fetchTennesseeCameras,
  MS: fetchMississippiCameras,
  AK: () =>
    fetchIbi511Cameras({ host: "https://511.alaska.gov", state: "AK" }),
  AL: fetchAlabamaCameras,
  AZ: () => fetchIbi511Cameras({ host: "https://az511.gov", state: "AZ" }),
  CA: () => fetchArcgisStateCameras("CA"),
  CT: () => fetchIbi511Cameras({ host: "https://ctroads.org", state: "CT" }),
  DE: fetchDelawareCameras,
  FL: () => fetchIbi511Cameras({ host: "https://fl511.com", state: "FL" }),
  GA: () => fetchIbi511Cameras({ host: "https://511ga.org", state: "GA" }),
  HI: () => fetchArcgisStateCameras("HI"),
  IA: () => fetchArcgisStateCameras("IA"),
  ID: () =>
    fetchIbi511Cameras({ host: "https://511.idaho.gov", state: "ID" }),
  IL: () => fetchArcgisStateCameras("IL"),
  IN: () =>
    fetchGraphql511Cameras({ origin: "https://511in.org", state: "IN" }),
  KS: () =>
    fetchGraphql511Cameras({ origin: "https://www.kandrive.gov", state: "KS" }),
  LA: () => fetchArcgisStateCameras("LA"),
  MD: fetchMarylandCameras,
  ME: () =>
    fetchIbi511Cameras({
      host: "https://newengland511.org",
      state: "ME",
      filterStateName: "Maine",
    }),
  MI: fetchMichiganCameras,
  MO: fetchMissouriCameras,
  NC: () => fetchArcgisStateCameras("NC"),
  ND: () => fetchArcgisStateCameras("ND"),
  NE: () =>
    fetchGraphql511Cameras({
      origin: "https://new.511.nebraska.gov",
      state: "NE",
    }),
  NH: () =>
    fetchIbi511Cameras({
      host: "https://newengland511.org",
      state: "NH",
      filterStateName: "New Hampshire",
    }),
  NM: fetchNewMexicoCameras,
  NV: () =>
    fetchIbi511Cameras({ host: "https://www.nvroads.com", state: "NV" }),
  OR: () => fetchArcgisStateCameras("OR"),
  PA: () =>
    fetchIbi511Cameras({ host: "https://www.511pa.com", state: "PA" }),
  TX: fetchTexasCameras,
  UT: () =>
    fetchIbi511Cameras({
      host: "https://www.udottraffic.utah.gov",
      state: "UT",
    }),
  VT: () =>
    fetchIbi511Cameras({
      host: "https://newengland511.org",
      state: "VT",
      filterStateName: "Vermont",
    }),
  WA: () => fetchArcgisStateCameras("WA"),
  WI: () => fetchIbi511Cameras({ host: "https://511wi.gov", state: "WI" }),
};

export function assertAdapterRegistry(): void {
  for (const state of SUPPORTED_CAMERA_STATES) {
    if (typeof CAMERA_ADAPTERS[state] !== "function") {
      throw new Error(`Missing camera adapter for ${state}`);
    }
  }
  const extra = Object.keys(CAMERA_ADAPTERS).filter(
    (k) => !SUPPORTED_CAMERA_STATES.includes(k as CameraState)
  );
  if (extra.length) {
    throw new Error(`Unexpected camera adapters: ${extra.join(",")}`);
  }
}
