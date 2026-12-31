"use client";

import { useEffect, useRef, useState } from "react";
import type { LocalNewsResponse } from "@/lib/localNews";

export function useLocalNews(opts: {
  enabled: boolean;
  origin: { lat: number; lng: number } | null;
  destination: { lat: number; lng: number } | null;
}) {
  const [news, setNews] = useState<LocalNewsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!opts.enabled || !opts.origin) {
      setNews(null);
      setLoading(false);
      return;
    }
    const ticket = ++seq.current;
    const params = new URLSearchParams({
      lat: String(opts.origin.lat),
      lng: String(opts.origin.lng),
    });
    if (opts.destination) {
      params.set("destLat", String(opts.destination.lat));
      params.set("destLng", String(opts.destination.lng));
    }
    setLoading(true);
    void fetch(`/api/local-news?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as LocalNewsResponse;
      })
      .then((payload) => {
        if (ticket !== seq.current) return;
        setNews(payload);
        setLoading(false);
      })
      .catch(() => {
        if (ticket !== seq.current) return;
        setLoading(false);
      });
    // Origin/destination objects are read through those coordinates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    opts.enabled,
    opts.origin?.lat,
    opts.origin?.lng,
    opts.destination?.lat,
    opts.destination?.lng,
  ]);

  return { news, loading };
}
