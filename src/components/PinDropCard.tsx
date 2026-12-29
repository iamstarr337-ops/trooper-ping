"use client";

import { useEffect, useRef, useState } from "react";
import { distanceKm } from "@/lib/geo";
import { MAX_NOTE_LENGTH, type PingType } from "@/lib/types";
import { formatCoordinateLabel } from "@/lib/reversePlace";
import { Car, Gauge, MapPin } from "lucide-react";
import TrustedReporterBadge from "./TrustedReporterBadge";

const REVERSE_DEBOUNCE_MS = 500;
const AWAY_FROM_GPS_KM = 0.05;

interface PinDropCardProps {
  pin: { lat: number; lng: number } | null;
  userPos: { lat: number; lng: number } | null;
  onMyLocation: () => void;
  onCancel: () => void;
  onSubmit: (data: {
    lat: number;
    lng: number;
    type: PingType;
    note?: string;
    anonymous: boolean;
    label: string;
  }) => Promise<void>;
  trustedReporter?: boolean;
}

export default function PinDropCard({
  pin,
  userPos,
  onMyLocation,
  onCancel,
  onSubmit,
  trustedReporter = false,
}: PinDropCardProps) {
  const [type, setType] = useState<PingType>("moving");
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const [anonymous, setAnonymous] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);
  const [lookupPending, setLookupPending] = useState(false);
  const [doneLabel, setDoneLabel] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const roundedLat = pin ? pin.lat.toFixed(4) : null;
  const roundedLng = pin ? pin.lng.toFixed(4) : null;
  const coords =
    roundedLat != null && roundedLng != null ? `${roundedLat}, ${roundedLng}` : null;
  const title = placeLabel || coords || "Drop the pin";
  const awayFromGps =
    pin != null &&
    userPos != null &&
    distanceKm(userPos.lat, userPos.lng, pin.lat, pin.lng) > AWAY_FROM_GPS_KM;

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const apply = () => {
      const height = Math.ceil(el.getBoundingClientRect().height + 18);
      document.documentElement.style.setProperty("--tp-pin-card-h", `${height}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--tp-pin-card-h");
    };
  }, [noteOpen, doneLabel, placeLabel, awayFromGps]);

  useEffect(() => {
    if (roundedLat == null || roundedLng == null) {
      setPlaceLabel(null);
      setLookupPending(false);
      return;
    }
    const controller = new AbortController();
    setPlaceLabel(null);
    setLookupPending(true);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        lat: roundedLat,
        lng: roundedLng,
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
            setPlaceLabel(data.label);
          } else {
            setPlaceLabel(null);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setPlaceLabel(null);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLookupPending(false);
        });
    }, REVERSE_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [roundedLat, roundedLng]);

  useEffect(() => {
    if (!doneLabel) return;
    const timer = window.setTimeout(onCancel, 1700);
    return () => window.clearTimeout(timer);
  }, [doneLabel, onCancel]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy && !doneLabel) onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, doneLabel, onCancel]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!pin || busy || doneLabel) return;
    setBusy(true);
    setError(null);
    const label = placeLabel || formatCoordinateLabel(pin.lat, pin.lng);
    try {
      await onSubmit({
        lat: pin.lat,
        lng: pin.lng,
        type,
        note: note.trim() || undefined,
        anonymous,
        label,
      });
      setDoneLabel(label);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not drop pin");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tp-pin-card-wrap pointer-events-none absolute inset-x-0 bottom-0 z-40 flex justify-center">
      <div ref={cardRef} className="pointer-events-auto w-full max-w-md">
        {doneLabel ? (
          <div
            role="status"
            data-testid="pin-drop-success"
            className="tp-glass rounded-[24px] px-4 py-4 shadow-2xl"
          >
            <p className="inline-flex items-center gap-1.5 text-base font-extrabold tracking-tight">
              {type === "speed_check" ? (
                "Speed check dropped"
              ) : (
                <>
                  <MapPin size={18} strokeWidth={2} aria-hidden />
                  Trooper pin dropped
                </>
              )}
            </p>
            <p className="mt-1 truncate text-sm text-zinc-200">{doneLabel}</p>
            <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
              {coords}
            </p>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            data-testid="pin-drop-card"
            aria-label="Drop a trooper pin"
            className="tp-glass rounded-[24px] px-3.5 pb-3 pt-3 shadow-2xl"
          >
            <div className="flex items-center gap-2.5">
              <MapPin
                size={26}
                strokeWidth={2}
                className="shrink-0 text-rose-400"
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <p
                  data-testid="pin-drop-label"
                  className="truncate text-[15px] font-extrabold leading-tight"
                >
                  {title}
                  {lookupPending && (
                    <span
                      className="ml-1.5 inline-block h-1.5 w-1.5 translate-y-[-1px] animate-pulse rounded-full bg-brand-teal-light align-middle"
                      aria-hidden
                    />
                  )}
                </p>
                <p
                  data-testid="pin-drop-coords"
                  className="mt-0.5 truncate font-mono text-[11px] text-zinc-400"
                >
                  {coords || "Pan or tap the map"}
                </p>
              </div>
              {awayFromGps && (
                <button
                  type="button"
                  data-testid="my-location"
                  onClick={onMyLocation}
                  className="shrink-0 rounded-full bg-brand-teal px-3 py-2 text-[11px] font-extrabold text-zinc-950"
                >
                  My Location
                </button>
              )}
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium text-zinc-400">
                Pan the map or tap a spot. No typing needed.
              </p>
              <TrustedReporterBadge visible={trustedReporter} />
            </div>

            <div className="mt-2 grid grid-cols-3 gap-1.5">
              <button
                type="button"
                data-testid="ping-type-moving"
                aria-pressed={type === "moving"}
                onClick={() => setType("moving")}
                className={`inline-flex items-center justify-center gap-1 rounded-2xl border px-1.5 py-3 text-[12px] font-bold leading-tight ${
                  type === "moving"
                    ? "border-orange-300 bg-orange-500/25 text-orange-100"
                    : "border-white/10 bg-black/20 text-zinc-300"
                }`}
              >
                <Car size={16} strokeWidth={2} aria-hidden />
                Moving
              </button>
              <button
                type="button"
                data-testid="ping-type-parked"
                aria-pressed={type === "parked"}
                onClick={() => setType("parked")}
                className={`inline-flex items-center justify-center gap-1 rounded-2xl border px-1.5 py-3 text-[12px] font-bold leading-tight ${
                  type === "parked"
                    ? "border-red-300 bg-red-500/25 text-red-100"
                    : "border-white/10 bg-black/20 text-zinc-300"
                }`}
              >
                <MapPin size={16} strokeWidth={2} aria-hidden />
                Parked
              </button>
              <button
                type="button"
                data-testid="ping-type-speed-check"
                aria-pressed={type === "speed_check"}
                onClick={() => setType("speed_check")}
                className={`inline-flex items-center justify-center gap-1 rounded-2xl border px-1.5 py-3 text-[12px] font-bold leading-tight ${
                  type === "speed_check"
                    ? "border-amber-300 bg-amber-500/25 text-amber-100"
                    : "border-white/10 bg-black/20 text-zinc-300"
                }`}
              >
                <Gauge size={16} strokeWidth={2} aria-hidden />
                Speed Check
              </button>
            </div>

            <div className="mt-2 flex items-center gap-2">
              {noteOpen ? (
                <input
                  type="text"
                  data-testid="pin-note"
                  value={note}
                  maxLength={MAX_NOTE_LENGTH}
                  autoComplete="off"
                  enterKeyHint="done"
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Optional note"
                  aria-label="Optional note"
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand-teal/50"
                />
              ) : (
                <button
                  type="button"
                  data-testid="add-note"
                  onClick={() => setNoteOpen(true)}
                  className="min-w-0 flex-1 rounded-xl px-1 py-2 text-left text-[12px] font-semibold text-zinc-300"
                >
                  Add a note (optional)
                </button>
              )}
              <button
                type="button"
                data-testid="anonymous-toggle"
                aria-pressed={anonymous}
                onClick={() => setAnonymous((value) => !value)}
                className={`shrink-0 rounded-full px-2.5 py-1.5 text-[11px] font-bold ${
                  anonymous
                    ? "bg-white/15 text-zinc-100"
                    : "bg-black/20 text-zinc-400"
                }`}
              >
                {anonymous ? "Anonymous" : "Named"}
              </button>
            </div>

            {error && (
              <p className="mt-2 text-sm text-red-300" role="alert">
                {error}
              </p>
            )}

            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                data-testid="pin-drop-cancel"
                onClick={onCancel}
                disabled={busy}
                className="w-[34%] rounded-2xl bg-white/10 py-3.5 text-sm font-bold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="drop-trooper-pin"
                disabled={busy || !pin}
                className="flex-1 rounded-2xl bg-brand-teal py-3.5 text-sm font-extrabold text-zinc-950 disabled:opacity-50"
              >
                {busy
                  ? "Dropping…"
                  : type === "speed_check"
                    ? "Drop Speed Check"
                    : "Drop Trooper Pin"}
              </button>
            </div>
            <p className="mt-2 text-center text-[10px] leading-relaxed text-zinc-500">
              Reporting is free. Only what you see — never while driving unsafely.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
