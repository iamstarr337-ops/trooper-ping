"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  CAMERA_STATE_COUNT,
  SUPPORTED_CAMERA_STATES,
  type Camera,
  type CameraState,
} from "@/lib/cameras/types";
import { pingFreshnessAt, pingTypeLabel, type Ping } from "@/lib/types";
import { formatDistanceMiles } from "@/lib/places";
import { distanceKm } from "@/lib/geo";
import type { MapStyleId } from "@/lib/mapStyles";
import AddToHomeScreen from "./AddToHomeScreen";
import HeatmapLayersControl from "./HeatmapLayersControl";
import TrustedReporterBadge from "./TrustedReporterBadge";
import type { HeatmapFilter } from "@/lib/heatmapShared";
import {
  Box,
  Camera as CameraIcon,
  Map,
  ScanSearch,
  Share2,
  Shield,
  Star,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

export type CameraStateFilter = CameraState | "all";

interface LayersSheetProps {
  open: boolean;
  onClose: () => void;
  mapStyle: MapStyleId;
  onMapStyle: (style: MapStyleId) => void;
  showCameras: boolean;
  camerasLoading: boolean;
  cameras: Camera[];
  cameraCount: number;
  cameraStateFilter: CameraStateFilter;
  onCameraStateFilter: (state: CameraStateFilter) => void;
  onToggleCameras: () => void;
  onNearbyCams: () => void;
  onPickCamera: (camera: Camera) => void;
  cameraCredits: string[];
  showEnforcementCameras: boolean;
  enforcementCount: number;
  onToggleEnforcementCameras: () => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  subscribed: boolean;
  stripeSubscribed: boolean;
  grantExpiresAt: string | null;
  nearbyCount: number;
  pings: Ping[];
  origin: { lat: number; lng: number } | null;
  onPickPing: (ping: Ping) => void;
  onSubscribe: () => void;
  onManageBilling: () => void;
  heatmapEnabled: boolean;
  heatmapLoading: boolean;
  heatmapFilter: HeatmapFilter;
  heatmapSparse: boolean;
  onToggleHeatmap: () => void;
  onHeatmapFilter: (filter: HeatmapFilter) => void;
  trustedReporter?: boolean;
  onInviteFriends: () => void;
  view3d: boolean;
  onToggleView3d: () => void;
  mapillaryAvailable: boolean;
  mapillaryCoverage: boolean;
  onToggleMapillaryCoverage: () => void;
}

function ageLabel(createdAt: string): string {
  const mins = Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
}

const MAP_STYLES: Array<[MapStyleId, string, string]> = [
  ["day", "Standard", "Bright daytime roads and labels"],
  ["night", "Dark", "Low-glare night driving map"],
  ["satellite", "Satellite", "Aerial imagery of highways"],
];

export default function LayersSheet({
  open,
  onClose,
  mapStyle,
  onMapStyle,
  showCameras,
  camerasLoading,
  cameras,
  cameraCount,
  cameraStateFilter,
  onCameraStateFilter,
  onToggleCameras,
  onNearbyCams,
  onPickCamera,
  cameraCredits,
  showEnforcementCameras,
  enforcementCount,
  onToggleEnforcementCameras,
  voiceEnabled,
  onToggleVoice,
  subscribed,
  stripeSubscribed,
  grantExpiresAt,
  nearbyCount,
  pings,
  origin,
  onPickPing,
  onSubscribe,
  onManageBilling,
  heatmapEnabled,
  heatmapLoading,
  heatmapFilter,
  heatmapSparse,
  onToggleHeatmap,
  onHeatmapFilter,
  trustedReporter = false,
  onInviteFriends,
  view3d,
  onToggleView3d,
  mapillaryAvailable,
  mapillaryCoverage,
  onToggleMapillaryCoverage,
}: LayersSheetProps) {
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

  if (!open) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-40">
      <button
        type="button"
        aria-label="Close Map & Alerts"
        className="pointer-events-auto absolute inset-0 bg-black/40"
        onClick={onClose}
      />
      <div className="tp-layers-sheet pointer-events-auto absolute inset-x-0 bottom-0 mx-auto w-full max-w-lg">
        <div className="tp-glass flex max-h-[min(78dvh,640px)] flex-col rounded-t-[24px] shadow-[0_-16px_48px_rgba(0,0,0,0.35)]">
          <div className="flex items-center justify-between px-4 pt-3 pb-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand-teal">
                TrooperPing
              </p>
              <h2 className="text-lg font-extrabold tracking-tight">Map & Alerts</h2>
              <p className="text-xs text-zinc-400">
                Cameras, map style, voice and pings
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Map & Alerts"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10"
            >
              <X size={18} strokeWidth={2} aria-hidden />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-[calc(var(--tp-safe-bottom)+16px)]">
            <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-teal/20 text-brand-teal-light">
                  <CameraIcon size={22} strokeWidth={2} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold">DOT Cameras</p>
                  <p className="text-[12px] leading-snug text-zinc-400">
                    Live highway cameras across {CAMERA_STATE_COUNT} states
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleCameras}
                  disabled={camerasLoading}
                  className={`shrink-0 rounded-full px-3 py-2 text-[12px] font-extrabold ${
                    showCameras
                      ? "bg-brand-teal text-zinc-950"
                      : "bg-white/10 text-zinc-100"
                  }`}
                >
                  {camerasLoading ? "Loading…" : showCameras ? "On" : "Off"}
                </button>
              </div>
              <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => onCameraStateFilter("all")}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                    cameraStateFilter === "all"
                      ? "bg-white/20 text-white"
                      : "bg-white/10 text-zinc-300"
                  }`}
                >
                  All states
                </button>
                {SUPPORTED_CAMERA_STATES.map((state) => (
                  <button
                    key={state}
                    type="button"
                    onClick={() => onCameraStateFilter(state)}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      cameraStateFilter === state
                        ? "bg-brand-teal text-zinc-950"
                        : "bg-white/10 text-zinc-200"
                    }`}
                  >
                    {state}
                  </button>
                ))}
              </div>
              {showCameras && (
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-[11px] text-zinc-400">
                    {cameraCount} camera{cameraCount === 1 ? "" : "s"} in view
                    {cameraStateFilter !== "all" ? ` · ${cameraStateFilter}` : ""}
                  </p>
                  <button
                    type="button"
                    onClick={onNearbyCams}
                    className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold"
                  >
                    Nearby cams
                  </button>
                </div>
              )}
              {showCameras && sortedCameras.length === 0 && !camerasLoading && (
                <p className="mt-2 text-center text-xs text-zinc-400">
                  No cameras in this view
                </p>
              )}
              {showCameras &&
                sortedCameras.slice(0, 40).map((camera) => {
                  const dist = origin
                    ? distanceKm(origin.lat, origin.lng, camera.lat, camera.lng)
                    : null;
                  return (
                    <button
                      key={camera.id}
                      type="button"
                      onClick={() => onPickCamera(camera)}
                      className="mt-1.5 flex w-full items-center justify-between rounded-2xl border border-white/10 bg-black/15 px-3 py-2 text-left"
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
                <p className="mt-2 text-[10px] leading-snug text-zinc-500">
                  Feeds: {cameraCredits.join(" · ")} · {CAMERA_STATE_COUNT} state
                  DOTs · as-is, not affiliated
                </p>
              )}
            </section>

            <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-200">
                  <ScanSearch size={22} strokeWidth={2} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold">Speed & red-light cameras</p>
                  <p className="text-[12px] leading-snug text-zinc-400">
                    Fixed enforcement cameras from OpenStreetMap. Not trooper reports.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleEnforcementCameras}
                  className={`shrink-0 rounded-full px-3 py-2 text-[12px] font-extrabold ${
                    showEnforcementCameras
                      ? "bg-brand-teal text-zinc-950"
                      : "bg-white/10 text-zinc-100"
                  }`}
                >
                  {showEnforcementCameras ? "On" : "Off"}
                </button>
              </div>
              {showEnforcementCameras && (
                <p className="mt-2 text-[11px] text-zinc-400">
                  {enforcementCount} camera{enforcementCount === 1 ? "" : "s"} in view
                  · © OpenStreetMap contributors
                </p>
              )}
            </section>

            <HeatmapLayersControl
              enabled={heatmapEnabled}
              loading={heatmapLoading}
              filter={heatmapFilter}
              sparse={heatmapSparse}
              subscribed={subscribed}
              onToggle={onToggleHeatmap}
              onFilter={onHeatmapFilter}
              onSubscribe={onSubscribe}
            />

            <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
              <div className="mb-2 flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-400/20 text-emerald-200">
                  <Map size={22} strokeWidth={2} aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-extrabold">Map Style</p>
                  <p className="text-[12px] leading-snug text-zinc-400">
                    Standard, Dark, or Satellite
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {MAP_STYLES.map(([id, label, subtitle]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onMapStyle(id)}
                    className={`rounded-2xl px-2 py-2.5 text-left ${
                      mapStyle === id
                        ? "bg-brand-teal text-zinc-950"
                        : "bg-white/10 text-zinc-100"
                    }`}
                  >
                    <span className="block text-[12px] font-extrabold">{label}</span>
                    <span
                      className={`mt-0.5 block text-[10px] leading-tight ${
                        mapStyle === id ? "text-zinc-800" : "text-zinc-400"
                      }`}
                    >
                      {subtitle}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-teal/20 text-brand-teal-light">
                  <Box size={22} strokeWidth={2} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold">3D</p>
                  <p className="text-[12px] leading-snug text-zinc-400">
                    Tilt the map, show buildings, and raise terrain
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="view-3d-toggle"
                  onClick={onToggleView3d}
                  className={`shrink-0 rounded-full px-3 py-2 text-[12px] font-extrabold ${
                    view3d
                      ? "bg-brand-teal text-zinc-950"
                      : "bg-white/10 text-zinc-100"
                  }`}
                >
                  {view3d ? "On" : "Off"}
                </button>
              </div>
            </section>

            {mapillaryAvailable && (
              <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-magenta/20 text-brand-magenta-light">
                    <CameraIcon size={22} strokeWidth={2} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold">Mapillary coverage</p>
                    <p className="text-[12px] leading-snug text-zinc-400">
                      Lite street-level photo lines on the map
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="mapillary-coverage-toggle"
                    onClick={onToggleMapillaryCoverage}
                    className={`shrink-0 rounded-full px-3 py-2 text-[12px] font-extrabold ${
                      mapillaryCoverage
                        ? "bg-brand-teal text-zinc-950"
                        : "bg-white/10 text-zinc-100"
                    }`}
                  >
                    {mapillaryCoverage ? "On" : "Off"}
                  </button>
                </div>
              </section>
            )}

            <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-200">
                  {voiceEnabled ? (
                    <Volume2 size={22} strokeWidth={2} aria-hidden />
                  ) : (
                    <VolumeX size={22} strokeWidth={2} aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold">Voice Alerts</p>
                  <p className="text-[12px] leading-snug text-zinc-400">
                    {subscribed
                      ? "Spoken trooper and speed-check warnings"
                      : "Pro spoken alerts for nearby troopers"}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="voice-alerts-toggle"
                  onClick={subscribed ? onToggleVoice : onSubscribe}
                  className={`shrink-0 rounded-full px-3 py-2 text-[12px] font-extrabold ${
                    subscribed && voiceEnabled
                      ? "bg-brand-teal text-zinc-950"
                      : subscribed
                        ? "bg-white/10 text-zinc-100"
                        : "bg-brand-magenta text-zinc-950"
                  }`}
                >
                  {subscribed ? (voiceEnabled ? "On" : "Muted") : "Pro"}
                </button>
              </div>
            </section>

            <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
              <div className="mb-2 flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-orange-400/20 text-orange-200">
                  <Shield size={22} strokeWidth={2} aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-extrabold">Nearby Pings</p>
                  <p className="text-[12px] leading-snug text-zinc-400">
                    {subscribed
                      ? "Live trooper and speed-check reports"
                      : "Lite sees reports 15+ min late; live pins need Pro"}
                  </p>
                </div>
              </div>
              {!subscribed && (
                <div className="rounded-2xl bg-white/10 px-3 py-3 text-center">
                  <p className="text-sm font-extrabold">
                    {nearbyCount > 0
                      ? `${nearbyCount} trooper${
                          nearbyCount === 1 ? "" : "s"
                        } nearby`
                      : "No trooper reports nearby — be the first to ping"}
                  </p>
                  <p className="mt-1 text-[12px] text-zinc-400">
                    You&apos;re seeing reports 15+ min late
                  </p>
                  <button
                    type="button"
                    onClick={onSubscribe}
                    className="mt-3 w-full rounded-2xl bg-brand-magenta py-2.5 text-sm font-extrabold text-zinc-950"
                  >
                    Unlock Pro — $5.99/mo
                  </button>
                </div>
              )}
              {sortedPings.length === 0 && subscribed && (
                <p className="px-1 py-2 text-center text-sm text-zinc-400">
                  No nearby pings right now
                </p>
              )}
              {sortedPings.map((ping) => {
                  const dist = origin
                    ? distanceKm(origin.lat, origin.lng, ping.lat, ping.lng)
                    : null;
                  return (
                    <button
                      key={ping.id}
                      type="button"
                      onClick={() => onPickPing(ping)}
                      className="mt-1.5 flex w-full items-center justify-between rounded-2xl border border-white/10 bg-black/15 px-3 py-2 text-left"
                    >
                      <span>
                        <span className="block text-sm font-semibold">
                          {pingTypeLabel(ping.type)}
                        </span>
                        <span className="text-[11px] text-zinc-400">
                          {ping.delayed ? "15+ min ago" : ageLabel(pingFreshnessAt(ping))}
                          {ping.anonymous ? " · anon" : ""}
                        </span>
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {formatDistanceMiles(dist)}
                      </span>
                    </button>
                  );
                })}
            </section>

            <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-magenta/20 text-brand-magenta-light">
                  <Share2 size={22} strokeWidth={2} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold">Invite friends</p>
                  <p className="text-[12px] leading-snug text-zinc-400">
                    Share your link. After a friend&apos;s first ping and phone
                    verification, you get 7 days of Pro.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onInviteFriends}
                className="mt-3 w-full rounded-2xl bg-brand-magenta px-3 py-3 text-left text-sm font-extrabold text-zinc-950"
              >
                Invite friends
              </button>
            </section>

            <section className="rounded-[20px] border border-white/10 bg-black/20 p-3">
              <div className="mb-2 flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-magenta/20 text-brand-magenta-light">
                  <Star size={22} strokeWidth={2} aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-extrabold">Pro / Account</p>
                  <p className="text-[12px] leading-snug text-zinc-400">
                    {stripeSubscribed
                      ? "Manage Pro, privacy, and terms"
                      : subscribed
                        ? grantExpiresAt
                          ? `Complimentary Pro through ${new Date(
                              grantExpiresAt
                            ).toLocaleDateString()}`
                          : "Complimentary Pro, privacy, and terms"
                        : "Upgrade to Pro $5.99/mo, privacy, and terms"}
                  </p>
                  <TrustedReporterBadge visible={trustedReporter} className="mt-1.5" />
                </div>
              </div>
              {stripeSubscribed ? (
                <button
                  type="button"
                  onClick={onManageBilling}
                  className="mb-2 w-full rounded-2xl border border-white/10 bg-black/15 px-3 py-3 text-left text-sm font-semibold"
                >
                  Manage Pro
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSubscribe}
                  className="mb-2 w-full rounded-2xl bg-brand-magenta px-3 py-3 text-left text-sm font-extrabold text-zinc-950"
                >
                  {subscribed ? "Keep Pro — $5.99/mo" : "Start Pro trial"}
                </button>
              )}
              <Link
                href="/privacy"
                className="mb-2 block rounded-2xl border border-white/10 bg-black/15 px-3 py-3 text-sm font-semibold"
              >
                Privacy
              </Link>
              <Link
                href="/terms"
                className="mb-2 block rounded-2xl border border-white/10 bg-black/15 px-3 py-3 text-sm font-semibold"
              >
                Terms
              </Link>
              <AddToHomeScreen />
              <p className="px-1 pt-2 text-[10px] leading-relaxed text-zinc-500">
                Crowdsourced · fades after ~45m · obey the law · no unsafe driving
              </p>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
