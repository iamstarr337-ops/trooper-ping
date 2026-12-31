"use client";

interface OfflineBannerProps {
  offline: boolean;
  usingSavedRoute: boolean;
  offlineReady: boolean;
  updateReady: boolean;
  onReloadUpdate: () => void;
}

export default function OfflineBanner({
  offline,
  usingSavedRoute,
  offlineReady,
  updateReady,
  onReloadUpdate,
}: OfflineBannerProps) {
  if (!offline && !usingSavedRoute && !offlineReady && !updateReady) return null;

  return (
    <div className="pointer-events-none flex flex-col items-center gap-1.5 px-3">
      {updateReady && (
        <button
          type="button"
          data-testid="sw-update-reload"
          onClick={onReloadUpdate}
          className="pointer-events-auto rounded-full bg-brand-teal px-3 py-1.5 text-[11px] font-extrabold text-zinc-950 shadow-lg"
        >
          Update ready — tap to reload
        </button>
      )}
      {usingSavedRoute && (
        <p
          data-testid="offline-saved-route"
          className="rounded-full bg-amber-300 px-3 py-1.5 text-[11px] font-extrabold text-zinc-950 shadow-lg"
        >
          No signal, using saved route
        </p>
      )}
      {!usingSavedRoute && offline && (
        <p className="rounded-full bg-zinc-100 px-3 py-1.5 text-[11px] font-extrabold text-zinc-900 shadow-lg">
          No signal
        </p>
      )}
      {offlineReady && !usingSavedRoute && (
        <p
          data-testid="offline-ready"
          className="rounded-full bg-[#10141c]/85 px-3 py-1.5 text-[11px] font-extrabold text-brand-teal shadow-lg ring-1 ring-brand-teal/40"
        >
          Offline ready
        </p>
      )}
    </div>
  );
}
