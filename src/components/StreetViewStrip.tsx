"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  fetchStreetView,
  MAPILLARY_IMAGE_ATTRIBUTION,
  type StreetViewImage,
} from "@/lib/streetview";

interface StreetViewStripProps {
  lat: number;
  lng: number;
  images?: StreetViewImage[] | null;
}

function formatCapturedAt(value: number | null): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  try {
    return new Date(value).toLocaleDateString();
  } catch {
    return null;
  }
}

export default function StreetViewStrip({
  lat,
  lng,
  images: provided = null,
}: StreetViewStripProps) {
  const [images, setImages] = useState<StreetViewImage[]>(provided || []);
  const [ready, setReady] = useState(provided != null);
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  useEffect(() => {
    if (provided) {
      setImages(provided);
      setReady(true);
      setOpenIndex(null);
      return;
    }
    const controller = new AbortController();
    setReady(false);
    setImages([]);
    setOpenIndex(null);
    void fetchStreetView(lat, lng, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setImages(data.available ? data.images : []);
        setReady(true);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setImages([]);
        setReady(true);
      });
    return () => controller.abort();
  }, [lat, lng, provided]);

  useEffect(() => {
    if (openIndex == null) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenIndex(null);
      if (event.key === "ArrowRight") {
        setOpenIndex((current) =>
          current == null ? current : Math.min(images.length - 1, current + 1)
        );
      }
      if (event.key === "ArrowLeft") {
        setOpenIndex((current) =>
          current == null ? current : Math.max(0, current - 1)
        );
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openIndex, images.length]);

  if (!ready || images.length === 0) return null;

  const active = openIndex != null ? images[openIndex] : null;
  const captured = active ? formatCapturedAt(active.capturedAt) : null;

  return (
    <div className="mt-3">
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-teal">
        Street view
      </p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {images.map((image, index) => (
          <button
            key={image.id}
            type="button"
            onClick={() => setOpenIndex(index)}
            className="relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/30"
            aria-label={`Open street view photo ${index + 1}`}
          >
            {/* Mapillary CDN thumbs; not next/image so we skip a remote host allowlist. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image.thumbUrl}
              alt=""
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-[10px] leading-snug text-zinc-500">
        {MAPILLARY_IMAGE_ATTRIBUTION}
      </p>

      {active && openIndex != null && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center">
          <button
            type="button"
            aria-label="Close street view"
            className="absolute inset-0"
            onClick={() => setOpenIndex(null)}
          />
          <div className="tp-glass relative z-10 w-full max-w-lg overflow-hidden rounded-[24px] shadow-2xl">
            <div className="flex items-center justify-between px-3 pt-3">
              <p className="text-sm font-extrabold">Street view</p>
              <button
                type="button"
                onClick={() => setOpenIndex(null)}
                aria-label="Close street view"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10"
              >
                <X size={16} strokeWidth={2} aria-hidden />
              </button>
            </div>
            <div className="relative mt-2 bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={active.thumbUrl}
                alt="Mapillary street-level photo"
                className="max-h-[60dvh] w-full object-contain"
                referrerPolicy="no-referrer"
              />
              <button
                type="button"
                aria-label="Previous photo"
                disabled={openIndex <= 0}
                onClick={() => setOpenIndex((current) => Math.max(0, (current ?? 0) - 1))}
                className="absolute left-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 disabled:opacity-30"
              >
                <ChevronLeft size={18} strokeWidth={2} aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Next photo"
                disabled={openIndex >= images.length - 1}
                onClick={() =>
                  setOpenIndex((current) =>
                    Math.min(images.length - 1, (current ?? 0) + 1)
                  )
                }
                className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 disabled:opacity-30"
              >
                <ChevronRight size={18} strokeWidth={2} aria-hidden />
              </button>
            </div>
            <div className="px-3 py-3">
              <p className="text-[11px] text-zinc-400">
                {openIndex + 1} / {images.length}
                {captured ? ` · ${captured}` : ""}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-zinc-400">
                {MAPILLARY_IMAGE_ATTRIBUTION}
                {" · "}
                <a
                  href={active.pageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-brand-teal"
                >
                  View on Mapillary
                </a>
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
