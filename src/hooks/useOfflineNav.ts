"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { NavProvider, NavRoute } from "@/lib/navigation";
import {
  isBrowserOffline,
  readActiveTrip,
  saveActiveTrip,
  type SavedTrip,
} from "@/lib/offlineStore";
import {
  corridorTileUrls,
  resolveOpenFreeMapTileTemplate,
  styleAssetUrls,
} from "@/lib/offlineTiles";
import {
  activateWaitingWorker,
  SW_UPDATE_EVENT,
} from "@/components/ServiceWorkerRegister";

export function useOfflineNav() {
  const [offline, setOffline] = useState(false);
  const [usingSavedRoute, setUsingSavedRoute] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const caching = useRef(false);

  useEffect(() => {
    const sync = () => setOffline(isBrowserOffline());
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    const onUpdate = () => setUpdateReady(true);
    window.addEventListener(SW_UPDATE_EVENT, onUpdate);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      window.removeEventListener(SW_UPDATE_EVENT, onUpdate);
    };
  }, []);

  const persistTrip = useCallback(
    async (opts: {
      destination: { lat: number; lng: number; name: string };
      origin: { lat: number; lng: number };
      route: NavRoute;
      provider: NavProvider;
      trafficAware: boolean;
      navigating: boolean;
      arrived?: boolean;
      remainingMeters?: number | null;
    }) => {
      try {
        await saveActiveTrip(opts);
      } catch {
        /* private mode */
      }
    },
    []
  );

  const cacheRouteTiles = useCallback(async (route: NavRoute) => {
    if (caching.current) return;
    if (!("serviceWorker" in navigator)) return;
    caching.current = true;
    try {
      const template = await resolveOpenFreeMapTileTemplate();
      const urls = corridorTileUrls(route.geometry.coordinates, template);
      const styleUrls = styleAssetUrls();
      const reg = await navigator.serviceWorker.ready;
      const worker = reg.active || navigator.serviceWorker.controller;
      if (!worker) return;
      await new Promise<void>((resolve) => {
        const onMessage = (event: MessageEvent) => {
          if (event.data?.type === "ROUTE_TILES_CACHED") {
            navigator.serviceWorker.removeEventListener("message", onMessage);
            setOfflineReady(Number(event.data.stored) > 0);
            resolve();
          }
        };
        navigator.serviceWorker.addEventListener("message", onMessage);
        worker.postMessage({
          type: "CACHE_ROUTE_TILES",
          urls,
          styleUrls,
        });
        window.setTimeout(() => {
          navigator.serviceWorker.removeEventListener("message", onMessage);
          resolve();
        }, 45_000);
      });
    } catch {
      /* tile cache is best-effort */
    } finally {
      caching.current = false;
    }
  }, []);

  const restoreTrip = useCallback(async (): Promise<SavedTrip | null> => {
    return readActiveTrip();
  }, []);

  const acceptRestoredTrip = useCallback(() => {
    setUsingSavedRoute(true);
    setOfflineReady(true);
  }, []);

  const markLiveRoute = useCallback(() => {
    setUsingSavedRoute(false);
  }, []);

  const reloadUpdate = useCallback(() => {
    activateWaitingWorker();
  }, []);

  return {
    offline,
    usingSavedRoute,
    offlineReady,
    updateReady,
    persistTrip,
    cacheRouteTiles,
    restoreTrip,
    acceptRestoredTrip,
    markLiveRoute,
    setUsingSavedRoute,
    setOfflineReady,
    reloadUpdate,
  };
}
