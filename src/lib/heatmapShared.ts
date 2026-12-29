export type HeatmapFilter = "now" | "weekday_nights" | "weekends" | "all";

export interface HeatCell {
  lat: number;
  lng: number;
  weight: number;
}

export const HEATMAP_SPARSE_MIN = 8;
export const LITE_HEATMAP_MAX_ZOOM = 11;
export const PRO_HEATMAP_MAX_ZOOM = 18;

export function isHeatmapFilter(value: unknown): value is HeatmapFilter {
  return (
    value === "now" ||
    value === "weekday_nights" ||
    value === "weekends" ||
    value === "all"
  );
}
