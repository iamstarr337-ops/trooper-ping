"use client";

import { poiCategoryForPlace, type PoiCategory } from "@/lib/poiIcons";
import type { PlaceResult } from "@/lib/places";

export default function PoiCategoryBadge({
  place,
  category,
  size = 36,
}: {
  place?: PlaceResult | null;
  category?: PoiCategory;
  size?: number;
}) {
  const resolved = category ?? (place ? poiCategoryForPlace(place) : null);
  if (!resolved) return null;
  const Icon = resolved.icon;
  const glyph = Math.round(size * 0.52);
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full shadow-sm ring-1 ring-white/80"
      style={{
        width: size,
        height: size,
        background: resolved.color,
      }}
      aria-hidden
    >
      <Icon size={glyph} strokeWidth={2.2} color="#ffffff" />
    </span>
  );
}
