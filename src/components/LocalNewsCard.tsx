"use client";

import { Newspaper, X } from "lucide-react";
import type { LocalNewsPlace, LocalNewsResponse } from "@/lib/localNews";

interface LocalNewsCardProps {
  open: boolean;
  news: LocalNewsResponse | null;
  loading: boolean;
  onClose: () => void;
}

function formatWhen(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const delta = Date.now() - ms;
  const mins = Math.round(delta / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(ms).toLocaleDateString();
}

function HeadlineList({
  headlines,
}: {
  headlines: LocalNewsPlace["headlines"];
}) {
  return (
    <ul className="mt-1.5 space-y-2">
      {headlines.map((item) => (
        <li key={item.link}>
          <a
            href={item.link}
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-2xl bg-white/5 px-3 py-2.5 hover:bg-white/10"
          >
            <span className="block text-[14px] font-extrabold leading-snug text-white">
              {item.title}
            </span>
            <span className="mt-1 block text-[11px] font-semibold text-zinc-400">
              {item.source}
              {item.publishedAt ? ` · ${formatWhen(item.publishedAt)}` : ""}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function PlaceHeadlines({ place }: { place: LocalNewsPlace }) {
  const sections =
    place.sections && place.sections.length > 0
      ? place.sections
      : [
          {
            label: `${place.city}${place.state ? `, ${place.state}` : ""}`,
            headlines: place.headlines,
          },
        ];
  return (
    <div className="mt-3">
      {sections.map((section) => (
        <div key={section.label} className="mt-3 first:mt-0">
          <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-400">
            {section.label}
          </p>
          {section.headlines.length === 0 ? (
            <p className="mt-2 text-sm text-zinc-400">No headlines right now.</p>
          ) : (
            <HeadlineList headlines={section.headlines} />
          )}
        </div>
      ))}
    </div>
  );
}

export function LocalNewsButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="local-news-button"
      className="tp-glass pointer-events-auto flex items-center gap-1.5 rounded-full px-3 py-2 text-[12px] font-extrabold shadow-lg"
    >
      <Newspaper size={16} strokeWidth={2} aria-hidden />
      Local news
    </button>
  );
}

export default function LocalNewsCard({
  open,
  news,
  loading,
  onClose,
}: LocalNewsCardProps) {
  if (!open) return null;
  return (
    <div className="tp-local-news pointer-events-none absolute inset-x-0 z-30">
      <div className="pointer-events-auto mx-auto w-full max-w-lg px-3 pb-[calc(var(--tp-sheet-collapsed)+var(--tp-safe-bottom)+58px)]">
        <div className="tp-glass max-h-[min(62vh,28rem)] overflow-y-auto rounded-[22px] p-3.5 shadow-2xl">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[15px] font-extrabold text-white">Local news</p>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close local news"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <X size={18} strokeWidth={2} aria-hidden />
            </button>
          </div>
          {loading && !news?.current && (
            <p className="mt-3 text-sm text-zinc-400">Loading headlines…</p>
          )}
          {news?.current && <PlaceHeadlines place={news.current} />}
          {news?.destination && <PlaceHeadlines place={news.destination} />}
          {!loading && !news?.current && (
            <p className="mt-3 text-sm text-zinc-400">
              Headlines are unavailable right now.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
