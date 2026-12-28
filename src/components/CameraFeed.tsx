"use client";

import { useEffect, useRef, useState } from "react";
import type { Camera } from "@/lib/cameras/types";

function tnSmartWayUrl(camera: Camera): string {
  const numericId = camera.id.replace(/^tn-/i, "");
  return (
    camera.sourceUrl ||
    `https://smartway.tn.gov/allcams/camera/${numericId}`
  );
}

export default function CameraFeed({ camera }: { camera: Camera }) {
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(
    camera.snapshotUrl ?? null
  );
  const [videoUrl, setVideoUrl] = useState<string | null>(
    camera.videoUrl ?? null
  );
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hlsNative, setHlsNative] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setSnapshotUrl(camera.snapshotUrl ?? null);
    setVideoUrl(camera.videoUrl ?? null);
    setErr(null);

    if (camera.state !== "MS") return;
    if (camera.snapshotUrl) return;

    const siteId = camera.id.replace(/^ms-/i, "");
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/cameras/ms/${siteId}`);
        if (!res.ok) throw new Error("load failed");
        const data = await res.json();
        if (cancelled) return;
        setSnapshotUrl(data.snapshotUrl || null);
        setVideoUrl(data.videoUrl || null);
      } catch {
        if (!cancelled) setErr("Snapshot unavailable");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [camera.id, camera.state, camera.snapshotUrl, camera.videoUrl]);

  const isHls =
    !!videoUrl &&
    (videoUrl.includes(".m3u8") || videoUrl.includes("/playlist.m3u8"));

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !isHls) {
      setHlsNative(false);
      return;
    }
    const supported = Boolean(
      el.canPlayType("application/vnd.apple.mpegurl") ||
        el.canPlayType("application/x-mpegURL")
    );
    setHlsNative(supported);
  }, [isHls, videoUrl]);

  const smartWayUrl = camera.state === "TN" ? tnSmartWayUrl(camera) : null;
  const showSource = camera.state !== "TN" && !!camera.sourceUrl;
  const videoLinkLabel = isHls
    ? "Open live stream (HLS)"
    : "Open video / stream";
  const sourceLabel = camera.state === "MS" ? "View on MDOT" : "Source";

  return (
    <div>
      {loading && (
        <p className="mt-2 text-[12px] text-zinc-400">Loading snapshot…</p>
      )}
      {err && !loading && (
        <p className="mt-2 text-[12px] text-amber-300">{err}</p>
      )}
      {snapshotUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={snapshotUrl}
          alt=""
          className="mt-3 w-full rounded-2xl border border-white/10 bg-zinc-900 object-cover"
          style={{ maxHeight: 180 }}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = "none";
          }}
        />
      )}
      {isHls && videoUrl && (
        <video
          ref={videoRef}
          src={hlsNative ? videoUrl : undefined}
          className={`mt-3 w-full rounded-2xl border border-white/10 bg-black ${
            hlsNative ? "" : "hidden"
          }`}
          style={{ maxHeight: 190 }}
          playsInline
          controls
          autoPlay
          muted
          onError={() => setHlsNative(false)}
        />
      )}
      <div className="mt-3 flex flex-col gap-1.5">
        {smartWayUrl ? (
          <>
            <a
              href={smartWayUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold text-sky-300"
            >
              Open on SmartWay
            </a>
            {videoUrl && (
              <a
                href={videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-zinc-400 underline"
              >
                HLS stream
              </a>
            )}
          </>
        ) : (
          videoUrl &&
          (!isHls || !hlsNative) && (
            <a
              href={videoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold text-sky-300"
            >
              {videoLinkLabel}
            </a>
          )
        )}
        {showSource && camera.sourceUrl && (
          <a
            href={camera.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-zinc-400 underline"
          >
            {sourceLabel}
          </a>
        )}
      </div>
      <p className="mt-3 text-[11px] leading-snug text-zinc-500">
        {camera.credit} · as-is DOT feed; not affiliated
      </p>
    </div>
  );
}
