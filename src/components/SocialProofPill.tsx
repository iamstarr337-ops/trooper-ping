"use client";

import { useEffect, useMemo, useState } from "react";
import {
  SOCIAL_PROOF_ROTATE_MS,
  qualifyingSocialProofLines,
  type SocialProofStats,
} from "@/lib/socialProof";

interface SocialProofPillProps {
  stats: SocialProofStats | null;
  insetForWeather?: boolean;
}

export default function SocialProofPill({
  stats,
  insetForWeather = false,
}: SocialProofPillProps) {
  const lines = useMemo(() => qualifyingSocialProofLines(stats), [stats]);
  const linesKey = lines.join("|");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
  }, [linesKey]);

  useEffect(() => {
    if (lines.length <= 1) return;
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % lines.length);
    }, SOCIAL_PROOF_ROTATE_MS);
    return () => window.clearInterval(id);
  }, [lines.length]);

  const label = lines[index] ?? lines[0];
  if (!label) return null;

  return (
    <div
      className={`mt-1.5 flex justify-center px-3 pointer-events-none ${
        insetForWeather ? "pl-[5.9rem] pr-[5.9rem]" : ""
      }`}
    >
      <p className="tp-glass max-w-[min(100%,18rem)] truncate rounded-full px-2.5 py-0.5 text-[10px] font-semibold tracking-tight text-zinc-300 shadow-md">
        {label}
      </p>
    </div>
  );
}
