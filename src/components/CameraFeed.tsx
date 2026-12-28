"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Camera } from "@/lib/cameras/types";
import {
  cameraNeedsResolve,
  isPlayableVideoUrl,
  snapshotRequestUrl,
} from "@/lib/cameras/feed";

const SNAPSHOT_REFRESH_MS = 4_000;
const HLS_START_TIMEOUT_MS = 8_000;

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

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const frameSrcRef = useRef<string | null>(null);
  const hlsRef = useRef<{ destroy: () => void } | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const tickTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const hlsTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadSeq = useRef(0);

  const destroyPlayer = useCallback(() => {
    if (hlsTimeout.current) {
      clearTimeout(hlsTimeout.current);
      hlsTimeout.current = null;
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const video = videoRef.current;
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

  useEffect(() => {
    setSnapshotUrl(camera.snapshotUrl ?? null);
    setVideoUrl(camera.videoUrl ?? null);
    setMuted(true);
    setPaused(false);
    setFrameSrc(null);
    frameSrcRef.current = null;
    setUpdatedAt(null);
    setSnapshotError(false);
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
        setSnapshotUrl(nextSnap);
        setVideoUrl(nextVideo);
        setMode(
          isPlayableVideoUrl(nextVideo)
            ? "video"
            : nextSnap
              ? "snapshot"
              : "info"
        );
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
  }, [camera]);

  const fallbackToSnapshot = useCallback(() => {
    destroyPlayer();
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
    destroyPlayer();
    video.muted = true;
    setMuted(true);

    const onReady = () => {
      if (hlsTimeout.current) {
        clearTimeout(hlsTimeout.current);
        hlsTimeout.current = null;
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
      destroyPlayer();
    };
  }, [mode, videoUrl, resolving, destroyPlayer, fallbackToSnapshot]);

  const loadSnapshot = useCallback(
    (manual = false) => {
      if (!snapshotUrl) return;
      const seq = ++loadSeq.current;
      const nextSrc = snapshotRequestUrl(snapshotUrl, Date.now());
      const img = new Image();
      img.onload = () => {
        if (seq !== loadSeq.current) return;
        frameSrcRef.current = nextSrc;
        setFrameSrc(nextSrc);
        setUpdatedAt(Date.now());
        setSnapshotError(false);
      };
      img.onerror = () => {
        if (seq !== loadSeq.current) return;
        if (!frameSrcRef.current) {
          setSnapshotError(true);
          setMode("info");
        } else if (manual) {
          setSnapshotError(true);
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
    loadSnapshot(true);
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

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  const goFullscreen = () => {
    const stage = stageRef.current;
    const video = videoRef.current;
    const iosVideo = video as HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
    };
    if (mode === "video" && iosVideo?.webkitEnterFullscreen) {
      iosVideo.webkitEnterFullscreen();
      return;
    }
    if (stage?.requestFullscreen) {
      void stage.requestFullscreen();
    }
  };

  const secondsAgo =
    updatedAt == null ? null : Math.max(0, Math.floor((now - updatedAt) / 1000));
  const sourceUrl = officialFeedUrl(camera);

  return (
    <div className="mt-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-sky-200">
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
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-zinc-100"
            >
              {muted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              onClick={goFullscreen}
              className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-zinc-100"
            >
              Fullscreen
            </button>
          </div>
        )}
        {mode === "snapshot" && (
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setPaused((v) => !v)}
              className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-zinc-100"
            >
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              onClick={() => loadSnapshot(true)}
              className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-zinc-100"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={goFullscreen}
              className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-zinc-100"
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

        {!resolving && mode === "video" && videoUrl && (
          <video
            ref={videoRef}
            className="aspect-video w-full bg-black object-contain"
            playsInline
            autoPlay
            muted={muted}
            controls
          />
        )}

        {!resolving && mode === "snapshot" && (
          <div className="relative aspect-video w-full bg-zinc-950">
            {frameSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={frameSrc}
                alt={camera.name}
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-zinc-400">
                {snapshotError ? "Snapshot unavailable" : "Loading snapshot…"}
              </div>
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
                className="mt-3 inline-flex w-full items-center justify-center rounded-2xl bg-sky-400 py-3 text-sm font-extrabold text-zinc-950"
              >
                Open Official DOT Feed
              </a>
            )}
          </div>
        )}
      </div>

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
    </div>
  );
}
