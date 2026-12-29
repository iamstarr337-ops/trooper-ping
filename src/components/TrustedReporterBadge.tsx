"use client";

import { BadgeCheck } from "lucide-react";

interface TrustedReporterBadgeProps {
  visible: boolean;
  className?: string;
}

/** Shown only in the reporter's own UI. Never attached to public pings. */
export default function TrustedReporterBadge({
  visible,
  className = "",
}: TrustedReporterBadgeProps) {
  if (!visible) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-emerald-400/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-200 ${className}`}
    >
      <BadgeCheck size={12} strokeWidth={2} aria-hidden />
      Trusted reporter
    </span>
  );
}
