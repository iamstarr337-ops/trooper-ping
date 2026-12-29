/** Soft over-limit chime. Independent of proximity / nav speech. */

import { readVoiceAlertsEnabled } from "@/lib/alertAudio";

type AudioContextCtor = typeof AudioContext;

let audioCtx: AudioContext | null = null;

function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext || w.webkitAudioContext || null;
}

function getAudioContext(): AudioContext | null {
  const Ctor = audioContextCtor();
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

/**
 * Play one quiet two-tone chime.
 * Honors the existing Voice Alerts mute, and an optional extra mute (nav Voice Off).
 */
export async function playSpeedLimitChime(
  extraMuted?: () => boolean
): Promise<void> {
  if (!readVoiceAlertsEnabled()) return;
  if (extraMuted?.()) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
      return;
    }
  }
  if (ctx.state !== "running") return;
  if (!readVoiceAlertsEnabled()) return;
  if (extraMuted?.()) return;

  const start = ctx.currentTime;
  const tones = [659, 784];
  tones.forEach((freq, index) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const at = start + index * 0.11;
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.028, at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.22);
  });
}
