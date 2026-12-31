"use client";

import { useState } from "react";
import { Smartphone, X } from "lucide-react";

interface PhoneVerifyCardProps {
  open: boolean;
  onClose: () => void;
  onVerified: () => void;
}

export default function PhoneVerifyCard({
  open,
  onClose,
  onVerified,
}: PhoneVerifyCardProps) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function sendCode() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/phone/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || data.error || "Could not send the code");
        return;
      }
      setSent(true);
    } catch {
      setError("Could not send the code");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/phone/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || data.error || "That code did not match");
        return;
      }
      onVerified();
    } catch {
      setError("Could not verify the code");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="pointer-events-none absolute inset-x-0 z-30 flex justify-center px-3"
      style={{ bottom: "calc(var(--tp-safe-bottom) + 92px)" }}
    >
      <div className="tp-glass pointer-events-auto w-full max-w-md rounded-[20px] px-4 py-3 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-brand-teal/20 text-brand-teal">
            <Smartphone size={20} strokeWidth={2} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold">Verify your phone</p>
            <p className="mt-0.5 text-[12px] leading-snug text-zinc-400">
              Confirm this invite with a one-time SMS code. Each phone number
              can count once.
            </p>
            <label className="mt-3 block text-[11px] font-semibold text-zinc-400">
              Mobile number
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white"
                placeholder="(555) 555-0100"
              />
            </label>
            {sent ? (
              <label className="mt-2 block text-[11px] font-semibold text-zinc-400">
                SMS code
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white"
                  placeholder="123456"
                />
              </label>
            ) : null}
            {error ? (
              <p className="mt-2 text-[12px] text-red-400" role="alert">
                {error}
              </p>
            ) : null}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={busy || !phone.trim() || (sent && !code.trim())}
                onClick={() => void (sent ? verifyCode() : sendCode())}
                className="flex-1 rounded-2xl bg-brand-teal py-2 text-[12px] font-extrabold text-zinc-950 disabled:opacity-50"
              >
                {busy ? "Working…" : sent ? "Verify code" : "Send code"}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-2xl bg-white/10 px-3 py-2 text-[12px] font-bold"
              >
                Later
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dismiss phone verification"
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400"
          >
            <X size={16} strokeWidth={2} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
