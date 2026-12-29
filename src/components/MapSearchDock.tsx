"use client";

import { useEffect, useRef } from "react";
import { MapPin } from "lucide-react";
import type { PlaceResult } from "@/lib/places";
import { formatDistanceMiles } from "@/lib/places";
import { distanceKm } from "@/lib/geo";
import {
  recentAsPlace,
  type RecentDestination,
} from "@/lib/recentDestinations";

interface MapSearchDockProps {
  searchOpen: boolean;
  onSearchOpen: (open: boolean) => void;
  searchQuery: string;
  onSearchQuery: (value: string) => void;
  searchResults: PlaceResult[];
  searchBusy: boolean;
  searchError: boolean;
  recentDestinations: RecentDestination[];
  origin: { lat: number; lng: number } | null;
  onRetrySearch: () => void;
  onPickPlace: (place: PlaceResult) => void;
  onDirections: (place: PlaceResult) => void;
  onClearRecents: () => void;
  onReport: () => void;
}

export default function MapSearchDock({
  searchOpen,
  onSearchOpen,
  searchQuery,
  onSearchQuery,
  searchResults,
  searchBusy,
  searchError,
  recentDestinations,
  origin,
  onRetrySearch,
  onPickPlace,
  onDirections,
  onClearRecents,
  onReport,
}: MapSearchDockProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!searchOpen) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, [searchOpen]);

  const showRecents =
    searchOpen && searchQuery.trim().length < 2 && recentDestinations.length > 0;
  const showResults = searchOpen && searchQuery.trim().length >= 2;

  return (
    <>
      {searchOpen && (
        <button
          type="button"
          aria-label="Close search"
          className="pointer-events-auto absolute inset-0 z-20 bg-black/25"
          onClick={() => {
            onSearchOpen(false);
            onSearchQuery("");
          }}
        />
      )}
    <div className="tp-search-dock pointer-events-none absolute inset-x-0 z-30">

      <div className="pointer-events-auto relative mx-auto w-full max-w-lg px-3 pb-[calc(var(--tp-safe-bottom)+10px)]">
        {searchOpen && (
          <div className="tp-glass tp-search-sheet mb-2 overflow-hidden rounded-[22px] shadow-2xl">
            <div className="flex items-center justify-between px-3.5 pt-3 pb-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-400">
                {showResults ? "Places" : "Recent destinations"}
              </p>
              {showRecents && (
                <button
                  type="button"
                  onClick={onClearRecents}
                  className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-zinc-200"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="tp-search-dropdown overflow-y-auto px-1 pb-2">
              {showRecents &&
                recentDestinations.map((item) => {
                  const place = recentAsPlace(
                    item,
                    origin
                      ? distanceKm(origin.lat, origin.lng, item.lat, item.lng)
                      : null
                  );
                  return (
                    <PlaceRow
                      key={`${item.id}-${item.lat}-${item.lng}`}
                      place={place}
                      onPick={onPickPlace}
                      onDirections={onDirections}
                    />
                  );
                })}
              {searchOpen &&
                searchQuery.trim().length < 2 &&
                recentDestinations.length === 0 && (
                  <p className="px-3 py-3 text-xs text-zinc-400">
                    Search a city, highway, airport, or business.
                  </p>
                )}
              {showResults && searchBusy && (
                <p className="px-3 py-2 text-xs text-zinc-400">Searching…</p>
              )}
              {showResults && !searchBusy && searchError && (
                <button
                  type="button"
                  onClick={onRetrySearch}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-amber-200"
                >
                  Search temporarily unavailable — tap to retry
                </button>
              )}
              {showResults &&
                !searchBusy &&
                !searchError &&
                searchResults.length === 0 && (
                  <p className="px-3 py-2 text-xs text-zinc-400">No places found</p>
                )}
              {showResults &&
                searchResults.map((place) => (
                  <PlaceRow
                    key={place.id}
                    place={place}
                    onPick={onPickPlace}
                    onDirections={onDirections}
                  />
                ))}
            </div>
          </div>
        )}

        <div className="tp-glass flex items-center gap-2 rounded-[22px] p-2 shadow-[0_12px_40px_rgba(0,0,0,0.32)]">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search places or highways</span>
            <input
              ref={inputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQuery(e.target.value)}
              onFocus={() => onSearchOpen(true)}
              placeholder="Search places or highways"
              enterKeyHint="search"
              className="w-full rounded-2xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-sm outline-none placeholder:text-zinc-400 focus:ring-2 focus:ring-brand-teal/50"
            />
          </label>
          {searchOpen ? (
            <button
              type="button"
              onClick={() => {
                onSearchOpen(false);
                onSearchQuery("");
              }}
              className="shrink-0 rounded-2xl bg-white/10 px-3 py-2.5 text-[12px] font-extrabold"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={onReport}
              data-testid="report-trooper"
              aria-label="Ping A Trooper Sighting"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-2xl bg-gradient-to-b from-brand-teal to-brand-teal-hover px-3.5 py-2.5 text-[13px] font-extrabold text-zinc-950 shadow-[0_8px_28px_rgb(var(--brand-teal-rgb)/0.4)]"
            >
              <MapPin size={16} strokeWidth={2} aria-hidden />
              Ping
            </button>
          )}
        </div>
      </div>
    </div>
    </>
  );
}

function PlaceRow({
  place,
  onPick,
  onDirections,
}: {
  place: PlaceResult;
  onPick: (place: PlaceResult) => void;
  onDirections: (place: PlaceResult) => void;
}) {
  return (
    <div className="flex w-full items-center gap-2 border-b border-white/5 px-3 py-2 last:border-0">
      <button
        type="button"
        onClick={() => onPick(place)}
        className="flex min-w-0 flex-1 items-start justify-between gap-2 py-0.5 text-left"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{place.name}</span>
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
        className="shrink-0 rounded-xl bg-brand-teal px-2.5 py-1.5 text-[11px] font-extrabold text-zinc-950"
      >
        Directions
      </button>
    </div>
  );
}
