"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { Camera } from "@/lib/cameras/types";
import {
  cameraNeedsResolve,
  isPlayableVideoUrl,
  snapshotRequestUrl,
} from "@/lib/cameras/feed";

const SNAPSHOT_REFRESH_MS = 4_000;
const HLS_START_TIMEOUT_MS = 8_000;
const FEED_BTN =
  "min-h-[32px] cursor-pointer touch-manipulation rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-zinc-100 disabled:cursor-wait disabled:opacity-60";

function tnSmartWayUrl(camera: Camera): string {
  const numericId = camera.id.replace(/^tn-/i, "");
  return (
    camera.sourceUrl ||
    `https://smartway.tn.gov/allcams/camera/${numericId}`
  );
}

function officialFeedUrl(camera: Camera): string | null {
  if (camera.state === "TN") return tnSmartWayUrl(camera);
  return camera.sourceUrl || null;
}

type IosVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
};

export default function CameraFeed({ camera }: { camera: Camera }) {
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(
    camera.snapshotUrl ?? null
  );
  const [videoUrl, setVideoUrl] = useState<string | null>(
    camera.videoUrl ?? null
  );
  const [resolving, setResolving] = useState(cameraNeedsResolve(camera));
  const [mode, setMode] = useState<"video" | "snapshot" | "info">(
    isPlayableVideoUrl(camera.videoUrl)
      ? "video"
      : camera.snapshotUrl
        ? "snapshot"
        : "info"
  );
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(false);
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [snapshotError, setSnapshotError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [videoNonce, setVideoNonce] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [portalReady, setPortalReady] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const frameSrcRef = useRef<string | null>(null);
  const hlsRef = useRef<{ destroy: () => void } | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const tickTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const hlsTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadSeq = useRef(0);
  const refreshingRef = useRef(false);
  const mutedRef = useRef(true);
  const streamKeyRef = useRef("");

  const destroyPlayer = useCallback((target?: HTMLVideoElement | null) => {
    if (hlsTimeout.current) {
      clearTimeout(hlsTimeout.current);
      hlsTimeout.current = null;
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const video = target ?? videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
  }, []);

  const stopSnapshotLoop = useCallback(() => {
    if (refreshTimer.current) {
      clearInterval(refreshTimer.current);
      refreshTimer.current = null;
    }
    if (tickTimer.current) {
      clearInterval(tickTimer.current);
      tickTimer.current = null;
    }
  }, []);

  const applyResolvedUrls = useCallback(
    (nextSnap: string | null, nextVideo: string | null) => {
      setSnapshotUrl(nextSnap);
      setVideoUrl(nextVideo);
      setMode(
        isPlayableVideoUrl(nextVideo)
          ? "video"
          : nextSnap
            ? "snapshot"
            : "info"
      );
    },
    []
  );

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    setSnapshotUrl(camera.snapshotUrl ?? null);
    setVideoUrl(camera.videoUrl ?? null);
    setMuted(true);
    mutedRef.current = true;
    streamKeyRef.current = "";
    setPaused(false);
    setFrameSrc(null);
    frameSrcRef.current = null;
    setUpdatedAt(null);
    setSnapshotError(false);
    setRefreshing(false);
    refreshingRef.current = false;
    setRefreshNonce(0);
    setVideoNonce(0);
    setLightboxOpen(false);
    setResolving(cameraNeedsResolve(camera));
    setMode(
      isPlayableVideoUrl(camera.videoUrl)
        ? "video"
        : camera.snapshotUrl
          ? "snapshot"
          : "info"
    );

    if (!cameraNeedsResolve(camera)) return;

    let cancelled = false;
    setResolving(true);
    (async () => {
      try {
        const res = await fetch(
          `/api/cameras/resolve?id=${encodeURIComponent(camera.id)}`
        );
        if (!res.ok) throw new Error("resolve failed");
        const data = await res.json();
        if (cancelled) return;
        const nextSnap = data.camera?.snapshotUrl || camera.snapshotUrl || null;
        const nextVideo = data.camera?.videoUrl || camera.videoUrl || null;
        applyResolvedUrls(nextSnap, nextVideo);
      } catch {
        if (!cancelled && !camera.snapshotUrl && !isPlayableVideoUrl(camera.videoUrl)) {
          setMode("info");
        }
      } finally {
        if (!cancelled) setResolving(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [camera, applyResolvedUrls]);

  const fallbackToSnapshot = useCallback(() => {
    destroyPlayer();
    setRefreshing(false);
    refreshingRef.current = false;
    if (snapshotUrl) {
      setMode("snapshot");
    } else {
      setMode("info");
    }
  }, [destroyPlayer, snapshotUrl]);

  useEffect(() => {
    if (mode !== "video" || !videoUrl || resolving) return;
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    destroyPlayer(video);
    const streamKey = `${videoUrl}:${videoNonce}`;
    if (streamKeyRef.current !== streamKey) {
      streamKeyRef.current = streamKey;
      video.muted = true;
      mutedRef.current = true;
      setMuted(true);
    } else {
      video.muted = mutedRef.current;
    }

    const onReady = () => {
      if (hlsTimeout.current) {
        clearTimeout(hlsTimeout.current);
        hlsTimeout.current = null;
      }
      if (refreshingRef.current) {
        refreshingRef.current = false;
        setRefreshing(false);
      }
    };
    video.addEventListener("playing", onReady);
    video.addEventListener("loadeddata", onReady);

    hlsTimeout.current = setTimeout(() => {
      if (!cancelled) fallbackToSnapshot();
    }, HLS_START_TIMEOUT_MS);

    const startNative = () => {
      video.src = videoUrl;
      void video.play().catch(() => {
        if (!cancelled) fallbackToSnapshot();
      });
    };

    (async () => {
      const native = Boolean(
        video.canPlayType("application/vnd.apple.mpegurl")
      );
      if (native) {
        startNative();
        return;
      }
      try {
        const { default: Hls } = await import("hls.js");
        if (cancelled) return;
        if (Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: true,
          });
          hlsRef.current = hls;
          hls.loadSource(videoUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            void video.play().catch(() => undefined);
          });
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal && !cancelled) fallbackToSnapshot();
          });
          return;
        }
      } catch {
        // Fall through to native/src assignment.
      }
      if (!cancelled) startNative();
    })();

    const onVideoError = () => {
      if (!cancelled) fallbackToSnapshot();
    };
    video.addEventListener("error", onVideoError);

    return () => {
      cancelled = true;
      video.removeEventListener("playing", onReady);
      video.removeEventListener("loadeddata", onReady);
      video.removeEventListener("error", onVideoError);
      destroyPlayer(video);
    };
  }, [
    mode,
    videoUrl,
    resolving,
    videoNonce,
    lightboxOpen,
    destroyPlayer,
    fallbackToSnapshot,
  ]);

  const loadSnapshot = useCallback(
    (manual = false) => {
      if (!snapshotUrl) return;
      const seq = ++loadSeq.current;
      const bust = Date.now() + seq;
      const nextSrc = snapshotRequestUrl(snapshotUrl, bust);
      if (manual) {
        refreshingRef.current = true;
        setRefreshing(true);
      }
      const img = new Image();
      img.onload = () => {
        if (seq !== loadSeq.current) return;
        frameSrcRef.current = nextSrc;
        setFrameSrc(nextSrc);
        setUpdatedAt(Date.now());
        setSnapshotError(false);
        refreshingRef.current = false;
        setRefreshing(false);
      };
      img.onerror = () => {
        if (seq !== loadSeq.current) return;
        refreshingRef.current = false;
        setRefreshing(false);
        setSnapshotError(true);
        if (!frameSrcRef.current) {
          setMode("info");
        }
      };
      img.src = nextSrc;
    },
    [snapshotUrl]
  );

  useEffect(() => {
    if (mode !== "snapshot" || !snapshotUrl || resolving) {
      stopSnapshotLoop();
      return;
    }
    loadSnapshot(refreshingRef.current);
    tickTimer.current = setInterval(() => setNow(Date.now()), 1000);
    if (!paused) {
      refreshTimer.current = setInterval(() => {
        loadSnapshot(false);
      }, SNAPSHOT_REFRESH_MS);
    }
    return () => {
      stopSnapshotLoop();
    };
  }, [
    mode,
    snapshotUrl,
    resolving,
    paused,
    refreshNonce,
    loadSnapshot,
    stopSnapshotLoop,
  ]);

  useEffect(() => {
    return () => {
      destroyPlayer();
      stopSnapshotLoop();
      loadSeq.current += 1;
    };
  }, [destroyPlayer, stopSnapshotLoop]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [lightboxOpen]);

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    mutedRef.current = video.muted;
    setMuted(video.muted);
  };

  const openLightbox = () => {
    setLightboxOpen(true);
  };

  const closeLightbox = () => {
    setLightboxOpen(false);
  };

  const goFullscreen = () => {
    if (mode === "snapshot") {
      openLightbox();
      return;
    }
    if (mode !== "video") return;

    const video = videoRef.current as IosVideo | null;
    if (video?.webkitEnterFullscreen && video.readyState >= 1) {
      try {
        video.webkitEnterFullscreen();
        return;
      } catch {
        // iOS throws if the video is not ready or fullscreen is blocked.
      }
    }

    const stage = stageRef.current;
    const nativeFullscreenAvailable =
      typeof document !== "undefined" &&
      document.fullscreenEnabled &&
      typeof stage?.requestFullscreen === "function";
    if (nativeFullscreenAvailable && stage) {
      try {
        const result = stage.requestFullscreen();
        void Promise.resolve(result)
          .then(() => {
            window.setTimeout(() => {
              if (!document.fullscreenElement) openLightbox();
            }, 250);
          })
          .catch(() => {
            openLightbox();
          });
        return;
      } catch {
        // Fall through to the in-app lightbox.
      }
    }

    openLightbox();
  };

  const refreshSnapshot = () => {
    if (!snapshotUrl || refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    setRefreshNonce((n) => n + 1);
  };

  const refreshVideo = async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      if (cameraNeedsResolve(camera)) {
        const res = await fetch(
          `/api/cameras/resolve?id=${encodeURIComponent(camera.id)}`
        );
        if (res.ok) {
          const data = await res.json();
          const nextSnap =
            data.camera?.snapshotUrl || snapshotUrl || camera.snapshotUrl || null;
          const nextVideo =
            data.camera?.videoUrl || videoUrl || camera.videoUrl || null;
          applyResolvedUrls(nextSnap, nextVideo);
          if (!isPlayableVideoUrl(nextVideo)) {
            refreshingRef.current = false;
            setRefreshing(false);
            return;
          }
          if (nextVideo !== videoUrl) return;
        }
      }
      setVideoNonce((n) => n + 1);
    } catch {
      setVideoNonce((n) => n + 1);
    }
  };

  const secondsAgo =
    updatedAt == null ? null : Math.max(0, Math.floor((now - updatedAt) / 1000));
  const sourceUrl = officialFeedUrl(camera);
  const showVideo = !resolving && mode === "video" && Boolean(videoUrl);
  const showSnapshot = !resolving && mode === "snapshot";

  const videoElement = (
    <video
      ref={videoRef}
      className="aspect-video h-full w-full bg-black object-contain"
      playsInline
      autoPlay
      muted={muted}
      controls
    />
  );

  const snapshotImage = frameSrc ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={frameSrc}
      alt={camera.name}
      className="h-full w-full cursor-pointer touch-manipulation object-contain"
      onClick={openLightbox}
    />
  ) : (
    <div className="flex h-full items-center justify-center text-sm text-zinc-400">
      {snapshotError ? "Snapshot unavailable" : "Loading snapshot…"}
    </div>
  );

  const refreshLabel = refreshing ? "Refreshing…" : "Refresh";

  const lightbox =
    portalReady && lightboxOpen
      ? createPortal(
          <div
            className="fixed inset-0 z-[100] flex flex-col bg-black"
            style={{
              paddingTop: "var(--tp-safe-top)",
              paddingBottom: "var(--tp-safe-bottom)",
              paddingLeft: "var(--tp-safe-left)",
              paddingRight: "var(--tp-safe-right)",
            }}
            role="dialog"
            aria-modal="true"
            aria-label={`${camera.name} fullscreen`}
          >
            <div className="flex items-start justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-brand-teal-light">
                    {camera.state}
                  </span>
                  {mode !== "info" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-red-300">
                      <span className="tp-live-dot h-1.5 w-1.5 rounded-full bg-red-500" />
                      {mode === "snapshot" ? "Live · Auto-refresh" : "Live"}
                    </span>
                  )}
                </div>
                <p className="truncate text-sm font-extrabold text-zinc-50">
                  {camera.name}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={closeLightbox}
                  className={`${FEED_BTN} px-3`}
                  aria-label="Done"
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={closeLightbox}
                  className={`${FEED_BTN} inline-flex min-w-[32px] items-center justify-center px-2`}
                  aria-label="Close fullscreen"
                >
                  <X size={16} strokeWidth={2} aria-hidden />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2">
              {mode === "video" && (
                <>
                  <button
                    type="button"
                    onClick={toggleMute}
                    className={FEED_BTN}
                  >
                    {muted ? "Unmute" : "Mute"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void refreshVideo()}
                    disabled={refreshing}
                    className={`${FEED_BTN} ${refreshing ? "animate-pulse" : ""}`}
                  >
                    {refreshLabel}
                  </button>
                </>
              )}
              {mode === "snapshot" && (
                <>
                  <button
                    type="button"
                    onClick={() => setPaused((v) => !v)}
                    className={FEED_BTN}
                  >
                    {paused ? "Resume" : "Pause"}
                  </button>
                  <button
                    type="button"
                    onClick={refreshSnapshot}
                    disabled={refreshing}
                    className={`${FEED_BTN} ${refreshing ? "animate-pulse" : ""}`}
                  >
                    {refreshLabel}
                  </button>
                </>
              )}
            </div>

            <div className="relative min-h-0 flex-1 bg-black">
              {showVideo && videoElement}
              {showSnapshot && (
                <div className="relative h-full w-full bg-zinc-950">
                  {snapshotImage}
                </div>
              )}
            </div>

            {mode === "snapshot" && snapshotError && frameSrc && (
              <p className="px-3 py-2 text-center text-[11px] text-amber-300">
                Refresh failed — retrying
              </p>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div
      className="mt-3"
      onPointerDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-brand-teal-light">
            {camera.state}
          </span>
          {mode !== "info" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-red-300">
              <span className="tp-live-dot h-1.5 w-1.5 rounded-full bg-red-500" />
              {mode === "snapshot" ? "Live · Auto-refresh" : "Live"}
            </span>
          )}
        </div>
        {mode === "video" && (
          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              className={FEED_BTN}
            >
              {muted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              onClick={() => void refreshVideo()}
              disabled={refreshing}
              className={`${FEED_BTN} ${refreshing ? "animate-pulse" : ""}`}
            >
              {refreshLabel}
            </button>
            <button
              type="button"
              onClick={goFullscreen}
              className={FEED_BTN}
            >
              Fullscreen
            </button>
          </div>
        )}
        {mode === "snapshot" && (
          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setPaused((v) => !v)}
              className={FEED_BTN}
            >
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              onClick={refreshSnapshot}
              disabled={refreshing}
              className={`${FEED_BTN} ${refreshing ? "animate-pulse" : ""}`}
            >
              {refreshLabel}
            </button>
            <button
              type="button"
              onClick={goFullscreen}
              className={FEED_BTN}
            >
              Fullscreen
            </button>
          </div>
        )}
      </div>

      <div
        ref={stageRef}
        className="relative overflow-hidden rounded-2xl border border-white/10 bg-black"
      >
        {resolving && (
          <div className="flex h-48 items-center justify-center text-sm text-zinc-400">
            Loading live feed…
          </div>
        )}

        {showVideo &&
          (lightboxOpen ? (
            <div className="flex aspect-video w-full items-center justify-center bg-black text-sm text-zinc-400">
              Playing fullscreen…
            </div>
          ) : (
            videoElement
          ))}

        {showSnapshot && (
          <div className="relative aspect-video w-full bg-zinc-950">
            {lightboxOpen ? (
              frameSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={frameSrc}
                  alt=""
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-zinc-400">
                  Viewing fullscreen…
                </div>
              )
            ) : (
              snapshotImage
            )}
          </div>
        )}

        {!resolving && mode === "info" && (
          <div className="px-4 py-5">
            <p className="text-sm font-semibold text-zinc-100">
              Live video is not published for this camera.
            </p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Open the official DOT feed for the latest image or stream.
            </p>
            {sourceUrl && (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex w-full items-center justify-center rounded-2xl bg-brand-teal py-3 text-sm font-extrabold text-zinc-950"
              >
                Open Official DOT Feed
              </a>
            )}
          </div>
        )}
      </div>

      {mode === "snapshot" && snapshotError && frameSrc && (
        <p className="mt-2 text-[11px] text-amber-300">
          Refresh failed — retrying
        </p>
      )}

      {mode === "snapshot" && (
        <p className="mt-2 text-[11px] text-zinc-500">
          {paused ? "Auto-refresh paused" : "Refreshing every 4 seconds"}
          {secondsAgo != null ? ` · updated ${secondsAgo}s ago` : ""}
        </p>
      )}

      {mode !== "info" && sourceUrl && (
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-block text-xs text-zinc-400 underline"
        >
          Official DOT feed
        </a>
      )}

      <p className="mt-2 text-[11px] leading-snug text-zinc-500">
        {camera.credit} · as-is DOT feed; not affiliated
      </p>

      {lightbox}
    </div>
  );
}
