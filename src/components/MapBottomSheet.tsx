"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CAMERA_STATE_COUNT, type Camera } from "@/lib/cameras/types";
import { pingFreshnessAt, pingTypeLabel, type Ping } from "@/lib/types";
import type { PlaceResult } from "@/lib/places";
import { formatDistanceMiles } from "@/lib/places";
import { distanceKm } from "@/lib/geo";
import {
  recentAsPlace,
  type RecentDestination,
} from "@/lib/recentDestinations";
import AddToHomeScreen from "./AddToHomeScreen";

export type SheetSnap = "collapsed" | "half" | "expanded";
type SheetTab = "pings" | "cameras" | "more";

interface MapBottomSheetProps {
  snap: SheetSnap;
  onSnap: (snap: SheetSnap) => void;
  status: string;
  pingCount: number;
  nearbyCount: number;
  cameraCount: number;
  showCameras: boolean;
  camerasLoading: boolean;
  subscribed: boolean;
  pings: Ping[];
  cameras: Camera[];
  origin: { lat: number; lng: number } | null;
  searchQuery: string;
  onSearchQuery: (value: string) => void;
  searchResults: PlaceResult[];
  searchBusy: boolean;
  searchError: boolean;
  recentDestinations: RecentDestination[];
  onRetrySearch: () => void;
  onPickPlace: (place: PlaceResult) => void;
  onDirections: (place: PlaceResult) => void;
  onClearRecents: () => void;
  onPickPing: (ping: Ping) => void;
  onPickCamera: (camera: Camera) => void;
  onReport: () => void;
  onToggleCameras: () => void;
  onNearbyCams: () => void;
  onSubscribe: () => void;
  onManageBilling: () => void;
  cameraCredits: string[];
}

function ageLabel(createdAt: string): string {
  const mins = Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
}

export default function MapBottomSheet({
  snap,
  onSnap,
  status,
  pingCount,
  nearbyCount,
  cameraCount,
  showCameras,
  camerasLoading,
  subscribed,
  pings,
  cameras,
  origin,
  searchQuery,
  onSearchQuery,
  searchResults,
  searchBusy,
  searchError,
  recentDestinations,
  onRetrySearch,
  onPickPlace,
  onDirections,
  onClearRecents,
  onPickPing,
  onPickCamera,
  onReport,
  onToggleCameras,
  onNearbyCams,
  onSubscribe,
  onManageBilling,
  cameraCredits,
}: MapBottomSheetProps) {
  const [tab, setTab] = useState<SheetTab>("pings");
  const [searchFocused, setSearchFocused] = useState(false);
  const dragStartY = useRef<number | null>(null);
  const dragStartSnap = useRef<SheetSnap>(snap);
  const dragged = useRef(false);

  const sortedPings = useMemo(() => {
    const list = [...pings];
    if (!origin) return list;
    return list.sort(
      (a, b) =>
        distanceKm(origin.lat, origin.lng, a.lat, a.lng) -
        distanceKm(origin.lat, origin.lng, b.lat, b.lng)
    );
  }, [pings, origin]);

  const sortedCameras = useMemo(() => {
    const list = [...cameras];
    if (!origin) return list;
    return list.sort(
      (a, b) =>
        distanceKm(origin.lat, origin.lng, a.lat, a.lng) -
        distanceKm(origin.lat, origin.lng, b.lat, b.lng)
    );
  }, [cameras, origin]);

  useEffect(() => {
    if (snap === "collapsed") return;
    if (showCameras && tab === "pings" && pingCount === 0) setTab("cameras");
  }, [snap, showCameras, tab, pingCount]);

  function cycleSnap() {
    if (snap === "collapsed") onSnap("half");
    else if (snap === "half") onSnap("expanded");
    else onSnap("collapsed");
  }

  function onPointerDown(e: React.PointerEvent) {
    dragStartY.current = e.clientY;
    dragStartSnap.current = snap;
    dragged.current = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (dragStartY.current == null) return;
    if (Math.abs(e.clientY - dragStartY.current) > 10) dragged.current = true;
  }

  function finishDrag(clientY: number) {
    if (dragStartY.current == null) return;
    const dy = clientY - dragStartY.current;
    dragStartY.current = null;
    if (!dragged.current || Math.abs(dy) < 18) {
      return;
    }
    if (dy < 0) {
      onSnap(dragStartSnap.current === "collapsed" ? "half" : "expanded");
    } else {
      onSnap(dragStartSnap.current === "expanded" ? "half" : "collapsed");
    }
  }

  const heightClass =
    snap === "collapsed"
      ? "h-[168px]"
      : snap === "half"
        ? "h-[48dvh]"
        : "h-[78dvh]";

  return (
    <div
      className={`tp-sheet pointer-events-auto absolute inset-x-0 z-30 mx-auto w-full max-w-lg ${heightClass}`}
    >
      <div className="tp-glass flex h-full flex-col rounded-t-[24px] shadow-[0_-12px_40px_rgba(0,0,0,0.28)]">
        <button
          type="button"
          aria-label="Resize sheet"
          className="tp-sheet-handle flex w-full flex-col items-center pt-2 pb-1"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => finishDrag(e.clientY)}
          onPointerCancel={() => {
            dragStartY.current = null;
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!dragged.current) cycleSnap();
          }}
        >
          <span className="h-1.5 w-10 rounded-full bg-white/35" />
        </button>

        <div className="px-3 pb-2">
          <label className="relative block min-w-0">
            <span className="sr-only">Search places</span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQuery(e.target.value)}
              onFocus={() => {
                setSearchFocused(true);
                if (snap === "collapsed") onSnap("half");
              }}
              onBlur={() => {
                window.setTimeout(() => setSearchFocused(false), 180);
              }}
              placeholder="Search businesses, airports, cities"
              className="w-full rounded-2xl border border-white/10 bg-black/20 px-3.5 py-2.5 text-sm outline-none placeholder:text-zinc-400 focus:ring-2 focus:ring-sky-400/50"
            />
          </label>
          <p className="mt-1.5 truncate px-1 text-[11px] text-zinc-400">
            {status}
            {showCameras
              ? ` · ${cameraCount} DOT camera${cameraCount === 1 ? "" : "s"}`
              : ""}
            {subscribed
              ? ` · ${pingCount} ping${pingCount === 1 ? "" : "s"}`
              : nearbyCount > 0
                ? ` · ${nearbyCount} nearby`
                : " · Lite"}
          </p>
        </div>

        {snap !== "collapsed" && (
          <div className="flex min-h-0 flex-1 flex-col px-3 pb-2">
            {searchFocused &&
              searchQuery.trim().length < 2 &&
              recentDestinations.length > 0 && (
                <div className="tp-search-dropdown mb-2 overflow-y-auto rounded-2xl border border-white/10 bg-black/20">
                  <div className="flex items-center justify-between px-3 py-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-400">
                      Recent destinations
                    </p>
                    <button
                      type="button"
                      onClick={onClearRecents}
                      className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-zinc-200"
                    >
                      Clear
                    </button>
                  </div>
                  {recentDestinations.map((item) => {
                    const place = recentAsPlace(
                      item,
                      origin
                        ? distanceKm(origin.lat, origin.lng, item.lat, item.lng)
                        : null
                    );
                    return (
                      <div
                        key={`${item.id}-${item.lat}-${item.lng}`}
                        className="flex w-full items-center gap-2 border-b border-white/5 px-3 py-2 last:border-0"
                      >
                        <button
                          type="button"
                          onClick={() => onPickPlace(place)}
                          className="flex min-w-0 flex-1 items-start justify-between gap-2 py-0.5 text-left"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold">
                              {place.name}
                            </span>
                            <span className="block truncate text-[11px] text-zinc-400">
                              {place.category}
                              {place.subtitle ? ` · ${place.subtitle}` : ""}
                            </span>
                          </span>
                          <span className="shrink-0 text-[11px] text-zinc-400">
                            {formatDistanceMiles(place.distanceKm)}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDirections(place)}
                          className="shrink-0 rounded-xl bg-sky-400 px-2.5 py-1.5 text-[11px] font-extrabold text-zinc-950"
                        >
                          Directions
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

            {searchQuery.trim().length >= 2 && (
              <div className="tp-search-dropdown mb-2 overflow-y-auto rounded-2xl border border-white/10 bg-black/20">
                {searchBusy && (
                  <p className="px-3 py-2 text-xs text-zinc-400">Searching…</p>
                )}
                {!searchBusy && searchError && (
                  <button
                    type="button"
                    onClick={onRetrySearch}
                    className="w-full px-3 py-2 text-left text-xs font-semibold text-amber-200"
                  >
                    Search temporarily unavailable — tap to retry
                  </button>
                )}
                {!searchBusy && !searchError && searchResults.length === 0 && (
                  <p className="px-3 py-2 text-xs text-zinc-400">No places found</p>
                )}
                {searchResults.map((place) => (
                  <div
                    key={place.id}
                    className="flex w-full items-center gap-2 border-b border-white/5 px-3 py-2 last:border-0"
                  >
                    <button
                      type="button"
                      onClick={() => onPickPlace(place)}
                      className="flex min-w-0 flex-1 items-start justify-between gap-2 py-0.5 text-left"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">
                          {place.name}
                        </span>
                        <span className="block truncate text-[11px] text-zinc-400">
                          {place.category} · {place.subtitle}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] text-zinc-400">
                        {formatDistanceMiles(place.distanceKm)}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDirections(place)}
                      className="shrink-0 rounded-xl bg-sky-400 px-2.5 py-1.5 text-[11px] font-extrabold text-zinc-950"
                    >
                      Directions
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="mb-2 grid grid-cols-3 gap-1 rounded-2xl bg-black/20 p-1">
              {(
                [
                  ["pings", "Pings"],
                  ["cameras", "Cameras"],
                  ["more", "More"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`rounded-xl py-1.5 text-xs font-bold ${
                    tab === id ? "bg-white/15 text-white" : "text-zinc-400"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
              {tab === "pings" && (
                <div className="space-y-1.5">
                  {!subscribed && (
                    <div className="rounded-[22px] border border-white/15 bg-white/10 px-4 py-5 text-center shadow-lg backdrop-blur-xl">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                        Live nearby activity
                      </p>
                      <p className="mt-2 text-base font-extrabold leading-snug">
                        {nearbyCount > 0
                          ? `${nearbyCount} active trooper${
                              nearbyCount === 1 ? "" : "s"
                            } near you`
                          : "Live trooper locations are a Pro feature"}
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                        Unlock exact pins, distances, and real-time alerts with
                        Pro. Reporting stays free so the map stays fresh.
                      </p>
                      <button
                        type="button"
                        onClick={onSubscribe}
                        className="mt-4 w-full rounded-2xl bg-sky-400 py-3 text-sm font-extrabold text-zinc-950"
                      >
                        Unlock Pro — $5.99/mo
                      </button>
                    </div>
                  )}
                  {subscribed && sortedPings.length === 0 && (
                    <p className="px-1 py-4 text-center text-sm text-zinc-400">
                      No nearby pings right now
                    </p>
                  )}
                  {subscribed && sortedPings.map((ping) => {
                    const dist = origin
                      ? distanceKm(origin.lat, origin.lng, ping.lat, ping.lng)
                      : null;
                    return (
                      <button
                        key={ping.id}
                        type="button"
                        onClick={() => onPickPing(ping)}
                        className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-black/15 px-3 py-2.5 text-left"
                      >
                        <span>
                          <span className="block text-sm font-semibold">
                            {pingTypeLabel(ping.type)}
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            {ageLabel(pingFreshnessAt(ping))}
                            {ping.anonymous ? " · anon" : ""}
                          </span>
                        </span>
                        <span className="text-[11px] text-zinc-400">
                          {formatDistanceMiles(dist)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {tab === "cameras" && (
                <div className="space-y-1.5">
                  <div className="mb-2 flex gap-2">
                    <button
                      type="button"
                      onClick={onToggleCameras}
                      disabled={camerasLoading}
                      className={`flex-1 rounded-xl py-2 text-xs font-bold ${
                        showCameras
                          ? "bg-sky-500/20 text-sky-100"
                          : "bg-white/10 text-zinc-200"
                      }`}
                    >
                      {camerasLoading
                        ? "Loading cameras…"
                        : showCameras
                          ? "Cameras on"
                          : "Show DOT cameras"}
                    </button>
                    {showCameras && (
                      <button
                        type="button"
                        onClick={onNearbyCams}
                        className="rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold"
                      >
                        Nearby cams
                      </button>
                    )}
                  </div>
                  {!showCameras && (
                    <p className="px-1 py-3 text-center text-sm text-zinc-400">
                      Turn on cameras to load live DOT feeds across{" "}
                      {CAMERA_STATE_COUNT} states
                    </p>
                  )}
                  {showCameras && (
                    <p className="px-1 pb-1 text-[11px] text-zinc-500">
                      Live DOT feeds · {CAMERA_STATE_COUNT} states
                    </p>
                  )}
                  {showCameras && sortedCameras.length === 0 && !camerasLoading && (
                    <p className="px-1 py-3 text-center text-sm text-zinc-400">
                      No cameras in this view
                    </p>
                  )}
                  {showCameras &&
                    sortedCameras.slice(0, 80).map((camera) => {
                      const dist = origin
                        ? distanceKm(
                            origin.lat,
                            origin.lng,
                            camera.lat,
                            camera.lng
                          )
                        : null;
                      return (
                        <button
                          key={camera.id}
                          type="button"
                          onClick={() => onPickCamera(camera)}
                          className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-black/15 px-3 py-2.5 text-left"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold">
                              {camera.name}
                            </span>
                            <span className="block truncate text-[11px] text-zinc-400">
                              {camera.state} · {camera.credit}
                            </span>
                          </span>
                          <span className="ml-2 shrink-0 text-[11px] text-zinc-400">
                            {formatDistanceMiles(dist)}
                          </span>
                        </button>
                      );
                    })}
                  {showCameras && cameraCredits.length > 0 && (
                    <p className="px-1 pt-2 text-[10px] leading-snug text-zinc-500">
                      Feeds: {cameraCredits.join(" · ")} · {CAMERA_STATE_COUNT} state DOTs · as-is, not affiliated
                    </p>
                  )}
                </div>
              )}

              {tab === "more" && (
                <div className="space-y-2">
                  <AddToHomeScreen />
                  {subscribed ? (
                    <button
                      type="button"
                      onClick={onManageBilling}
                      className="w-full rounded-2xl border border-white/10 bg-black/15 px-3 py-3 text-left text-sm font-semibold"
                    >
                      Manage billing
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onSubscribe}
                      className="w-full rounded-2xl bg-sky-400 px-3 py-3 text-left text-sm font-extrabold text-zinc-950"
                    >
                      Unlock Pro — $5.99/mo
                    </button>
                  )}
                  <Link
                    href="/privacy"
                    className="block rounded-2xl border border-white/10 bg-black/15 px-3 py-3 text-sm font-semibold"
                  >
                    Privacy
                  </Link>
                  <Link
                    href="/terms"
                    className="block rounded-2xl border border-white/10 bg-black/15 px-3 py-3 text-sm font-semibold"
                  >
                    Terms
                  </Link>
                  <p className="px-1 pt-1 text-[10px] leading-relaxed text-zinc-500">
                    Crowdsourced · fades after ~45m · obey the law · no unsafe
                    driving
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="px-3 pb-[calc(var(--tp-safe-bottom)+10px)]">
          <button
            type="button"
            onClick={onReport}
            data-testid="report-trooper"
            className="w-full whitespace-nowrap rounded-2xl bg-gradient-to-b from-sky-400 to-sky-600 px-3 py-3 text-[13px] font-extrabold text-zinc-950 shadow-[0_8px_28px_rgba(14,165,233,0.4)]"
          >
            📍 Ping A Trooper Sighting
          </button>
        </div>
      </div>
    </div>
  );
}
