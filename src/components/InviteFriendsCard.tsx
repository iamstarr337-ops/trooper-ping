"use client";

import { Share2, X } from "lucide-react";

interface InviteFriendsCardProps {
  open: boolean;
  inviteUrl: string | null;
  onInvite: () => void;
  onClose: () => void;
}

export default function InviteFriendsCard({
  open,
  inviteUrl,
  onInvite,
  onClose,
}: InviteFriendsCardProps) {
  if (!open) return null;

  return (
    <div
      className="pointer-events-none absolute inset-x-0 z-30 flex justify-center px-3"
      style={{ bottom: "calc(var(--tp-safe-bottom) + 92px)" }}
    >
      <div className="tp-glass pointer-events-auto w-full max-w-md rounded-[20px] px-4 py-3 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-brand-magenta/20 text-brand-magenta-light">
            <Share2 size={20} strokeWidth={2} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold">Invite friends</p>
            <p className="mt-0.5 text-[12px] leading-snug text-zinc-400">
              Share your link. After a friend drops a first ping and verifies
              their phone, you get 7 days of Pro.
            </p>
            {inviteUrl && (
              <p className="mt-1 truncate text-[11px] text-zinc-500">{inviteUrl}</p>
            )}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={onInvite}
                className="flex-1 rounded-2xl bg-brand-magenta py-2 text-[12px] font-extrabold text-zinc-950"
              >
                Share invite
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-2xl bg-white/10 px-3 py-2 text-[12px] font-bold"
              >
                Not now
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dismiss invite prompt"
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400"
          >
            <X size={16} strokeWidth={2} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
