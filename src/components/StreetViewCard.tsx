"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { formatCoordinateLabel } from "@/lib/reversePlace";
import type { StreetViewImage } from "@/lib/streetview";
import StreetViewStrip from "./StreetViewStrip";

interface StreetViewCardProps {
  lat: number;
  lng: number;
  images: StreetViewImage[];
  onClose: () => void;
}

export default function StreetViewCard({
  lat,
  lng,
  images,
  onClose,
}: StreetViewCardProps) {
  const [label, setLabel] = useState<string | null>(null);
  const coords = formatCoordinateLabel(lat, lng);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      lat: lat.toFixed(5),
      lng: lng.toFixed(5),
    });
    fetch(`/api/places/reverse?${params.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (
          res.ok &&
          data.source !== "coordinates" &&
          typeof data.label === "string"
        ) {
          setLabel(data.label);
        } else {
          setLabel(null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLabel(null);
      });
    return () => controller.abort();
  }, [lat, lng]);

  if (images.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[calc(var(--tp-sheet-collapsed)+var(--tp-safe-bottom)+8px)]">
      <div
        className="tp-glass tp-feature-card pointer-events-auto w-full max-w-md rounded-[24px] p-4 shadow-2xl"
        onPointerDown={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand-teal">
              Street view
            </p>
            <h2 className="truncate text-lg font-extrabold tracking-tight leading-snug">
              {label || "Road"}
            </h2>
            <p className="truncate font-mono text-[11px] text-zinc-400">{coords}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 min-h-[32px] w-8 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-full bg-white/10 text-zinc-200"
            aria-label="Close"
          >
            <X size={18} strokeWidth={2} aria-hidden />
          </button>
        </div>
        <StreetViewStrip lat={lat} lng={lng} images={images} />
      </div>
    </div>
  );
}
