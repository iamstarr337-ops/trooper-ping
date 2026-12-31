"use client";

import { CAMERA_STATE_COUNT } from "@/lib/cameras/types";
import { Check, X } from "lucide-react";

interface PaywallModalProps {
  open: boolean;
  onClose: () => void;
  onSubscribe: () => void;
  busy?: boolean;
  error?: string | null;
  socialProofLine?: string | null;
  trialDays?: number;
  trialAlreadyUsed?: boolean;
}

export default function PaywallModal({
  open,
  onClose,
  onSubscribe,
  busy,
  error,
  socialProofLine,
  trialDays = 7,
  trialAlreadyUsed = false,
}: PaywallModalProps) {
  const showTrial = !trialAlreadyUsed && trialDays > 0;
  const billingCopy = showTrial
    ? `Start a ${trialDays}-day trial. A card is required. After the trial, Pro bills $5.99/mo unless you cancel. Cancel anytime.`
    : "Subscribe for $5.99/mo. Cancel anytime.";
  const cta = showTrial
    ? `Start ${trialDays}-day trial`
    : "Subscribe — $5.99/mo";
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center pb-[env(safe-area-inset-bottom,0px)] pt-[env(safe-area-inset-top,0px)]">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="tp-glass relative mx-3 mb-3 w-full max-w-md rounded-[24px] p-6 shadow-2xl sm:mb-0">
        <div className="flex justify-center mb-4">
          <img
            src="/brand/logo.png"
            alt="TrooperPing"
            width={96}
            height={96}
            className="h-24 w-24 rounded-full object-cover ring-2 ring-amber-500/50 shadow-lg"
          />
        </div>
        <div className="flex items-start justify-between mb-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-magenta">
              TrooperPing Pro
            </p>
            <h2 className="text-xl font-extrabold tracking-tight mt-1">
              Unlock live trooper locations
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center text-zinc-400 hover:text-white"
          >
            <X size={20} strokeWidth={2} aria-hidden />
          </button>
        </div>

        <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
          Lite stays free for the full map, places, compass, speedometer,
          {CAMERA_STATE_COUNT}-state DOT cameras, and reporting. Pro adds live trooper pins,
          exact distances, and real-time alerts.
        </p>

        {socialProofLine ? (
          <p className="mb-4 text-center text-[12px] font-semibold text-zinc-300">
            {socialProofLine}
          </p>
        ) : null}

        <div className="mb-4 grid gap-3">
          <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Lite · Free
            </p>
            <ul className="mt-2 space-y-1.5 text-sm text-zinc-300">
              <li className="flex gap-2">
                <Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-emerald-400" aria-hidden /> Full map, places, compass &amp; speedometer
              </li>
              <li className="flex gap-2">
                <Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-emerald-400" aria-hidden /> {CAMERA_STATE_COUNT}-state DOT cameras &amp; reporting
              </li>
            </ul>
          </div>
          <div className="rounded-2xl border border-brand-magenta/30 bg-brand-magenta/10 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand-magenta-light">
              Pro · $5.99/mo
            </p>
            <ul className="mt-2 space-y-1.5 text-sm text-zinc-200">
              <li className="flex gap-2">
                <Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-brand-magenta" aria-hidden /> Live trooper locations on the map
              </li>
              <li className="flex gap-2">
                <Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-brand-magenta" aria-hidden /> Exact distances &amp; real-time alerts
              </li>
              <li className="flex gap-2">
                <Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-brand-magenta" aria-hidden /> Flag inaccurate pings
              </li>
            </ul>
          </div>
        </div>

        <div className="rounded-xl bg-zinc-800/80 border border-zinc-700 px-4 py-3 mb-4">
          <div className="flex items-baseline justify-between">
            <span className="text-zinc-400 text-sm">
              {showTrial ? `${trialDays}-day trial · card required` : "Monthly · cancel anytime"}
            </span>
            <span className="text-2xl font-extrabold text-white">
              $5.99
              <span className="text-sm font-semibold text-zinc-400">/mo</span>
            </span>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-zinc-300">
            {billingCopy}
          </p>
        </div>

        {error && (
          <p className="text-sm text-red-400 mb-3" role="alert">
            {error}
          </p>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={onSubscribe}
          className="w-full rounded-xl bg-gradient-to-b from-brand-magenta to-brand-magenta-hover text-zinc-950 font-extrabold text-base py-3.5 shadow-[0_8px_28px_rgb(var(--brand-magenta-rgb)/0.4)] disabled:opacity-50 active:scale-[0.98] transition"
        >
          {busy ? "Redirecting…" : cta}
        </button>

        <p className="text-[10px] text-zinc-500 mt-3 text-center leading-relaxed">
          {billingCopy} Secure checkout via Stripe.
        </p>
      </div>
    </div>
  );
}
