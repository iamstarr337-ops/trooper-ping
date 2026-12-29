"use client";

import { useCallback, useEffect, useState } from "react";
import type { HeatCell, HeatmapFilter } from "@/lib/heatmapShared";

export function useHeatmap(enabled: boolean, filter: HeatmapFilter) {
  const [cells, setCells] = useState<HeatCell[]>([]);
  const [sparse, setSparse] = useState(false);
  const [detail, setDetail] = useState<"low" | "full">("low");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setCells([]);
      setSparse(false);
      return;
    }
    setLoading(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const params = new URLSearchParams({ filter, tz });
      const res = await fetch(`/api/heatmap?${params.toString()}`);
      if (!res.ok) throw new Error("heatmap failed");
      const data = await res.json();
      setCells(Array.isArray(data.cells) ? data.cells : []);
      setSparse(Boolean(data.sparse));
      setDetail(data.detail === "full" ? "full" : "low");
    } catch {
      setCells([]);
      setSparse(true);
    } finally {
      setLoading(false);
    }
  }, [enabled, filter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { cells, sparse, detail, loading, refresh };
}
