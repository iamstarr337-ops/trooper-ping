"use client";

import { CAMERA_STATE_COUNT } from "@/lib/cameras/types";
import { Check, X } from "lucide-react";
import { useEffect } from "react";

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

  useEffect(() => {
    if (!open) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="tp-paywall-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tp-paywall-title"
    >
      <button
        type="button"
        aria-label="Close"
        className="tp-paywall-backdrop"
        onClick={onClose}
      />
      <div className="tp-paywall-sheet">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="tp-paywall-close tp-paywall-close-mobile"
        >
          <X size={20} strokeWidth={2} aria-hidden />
        </button>
        <div className="tp-paywall-scroll">
          <div className="tp-paywall-logo-wrap">
            <img
              src="/brand/logo.png"
              alt="TrooperPing"
              width={96}
              height={96}
              className="tp-paywall-logo rounded-full object-cover ring-2 ring-amber-500/50 shadow-lg"
            />
          </div>
          <div className="tp-paywall-heading">
            <div className="pr-10 sm:pr-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-magenta">
                TrooperPing Pro
              </p>
              <h2
                id="tp-paywall-title"
                className="tp-paywall-title font-extrabold tracking-tight"
              >
                Unlock live trooper locations
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="tp-paywall-close tp-paywall-close-desktop"
            >
              <X size={20} strokeWidth={2} aria-hidden />
            </button>
          </div>

          <p className="tp-paywall-intro text-zinc-400 leading-snug">
            Lite stays free for the full map, places, compass, speedometer,{" "}
            {CAMERA_STATE_COUNT}-state DOT cameras, and reporting. Pro adds live
            trooper pins, exact distances, and real-time alerts.
          </p>

          {socialProofLine ? (
            <p className="tp-paywall-proof text-center font-semibold text-zinc-300">
              {socialProofLine}
            </p>
          ) : null}

          <div className="tp-paywall-plans">
            <div className="tp-paywall-plan rounded-2xl border border-white/10 bg-black/20">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Lite · Free
              </p>
              <ul className="tp-paywall-plan-list text-zinc-300">
                <li className="flex gap-2">
                  <Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-emerald-400" aria-hidden /> Full map, places, compass &amp; speedometer
                </li>
                <li className="flex gap-2">
                  <Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-emerald-400" aria-hidden /> {CAMERA_STATE_COUNT}-state DOT cameras &amp; reporting
                </li>
              </ul>
            </div>
            <div className="tp-paywall-plan rounded-2xl border border-brand-magenta/30 bg-brand-magenta/10">
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand-magenta-light">
                Pro · $5.99/mo
              </p>
              <ul className="tp-paywall-plan-list text-zinc-200">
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

          <div className="tp-paywall-price rounded-xl bg-zinc-800/80 border border-zinc-700">
            <div className="flex items-baseline justify-between">
              <span className="text-zinc-400 text-sm">
                {showTrial ? `${trialDays}-day trial · card required` : "Monthly · cancel anytime"}
              </span>
              <span className="text-2xl font-extrabold text-white">
                $5.99
                <span className="text-sm font-semibold text-zinc-400">/mo</span>
              </span>
            </div>
            <p className="tp-paywall-billing text-zinc-300">
              {billingCopy}
            </p>
          </div>
        </div>

        <div className="tp-paywall-footer">
          {error && (
            <p className="text-sm text-red-400 mb-2" role="alert">
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={onSubscribe}
            className="tp-paywall-cta w-full rounded-xl bg-gradient-to-b from-brand-magenta to-brand-magenta-hover text-zinc-950 font-extrabold shadow-[0_8px_28px_rgb(var(--brand-magenta-rgb)/0.4)] disabled:opacity-50 active:scale-[0.98] transition"
          >
            {busy ? "Redirecting…" : cta}
          </button>

          <p className="tp-paywall-fineprint text-zinc-500 text-center leading-snug">
            Secure checkout via Stripe.
          </p>
        </div>
      </div>
    </div>
  );
}
