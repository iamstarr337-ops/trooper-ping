const VOICE_KEY = "tp-voice-alerts";

type AudioContextCtor = typeof AudioContext;

let audioCtx: AudioContext | null = null;
let audioPrimed = false;
let speechPrimed = false;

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

export function readVoiceAlertsEnabled(): boolean {
  try {
    return window.localStorage.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function writeVoiceAlertsEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(VOICE_KEY, enabled ? "on" : "off");
  } catch {
    /* private mode */
  }
}

/** Resume audio and prime speech after a user gesture. Safe to call repeatedly. */
export function unlockAlertAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
      if (!audioPrimed) {
        const buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
        audioPrimed = true;
      }
    }
  } catch {
    /* blocked until a gesture, or unsupported */
  }

  if (speechPrimed) return;
  try {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    if (typeof SpeechSynthesisUtterance === "undefined") return;
    // A silent utterance on a gesture helps iOS Safari allow later speech.
    const prime = new SpeechSynthesisUtterance(" ");
    prime.volume = 0;
    window.speechSynthesis.speak(prime);
    speechPrimed = true;
  } catch {
    /* blocked */
  }
}

async function playChime(): Promise<void> {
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

  const start = ctx.currentTime;
  const tones = [784, 1046];
  tones.forEach((freq, index) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const at = start + index * 0.09;
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.045, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.18);
  });

  await new Promise((resolve) => {
    window.setTimeout(resolve, 280);
  });
}

function speak(text: string): void {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  if (typeof SpeechSynthesisUtterance === "undefined") return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = 1.02;
  utterance.pitch = 1;
  window.speechSynthesis.speak(utterance);
}

/** Chime, then speak. Fails silently when audio or speech is blocked or muted. */
export async function playProximityCallout(
  text: string,
  isMuted: () => boolean
): Promise<void> {
  if (isMuted()) return;
  try {
    await playChime();
  } catch {
    /* blocked */
  }
  if (isMuted()) return;
  try {
    speak(text);
  } catch {
    /* blocked */
  }
}

export function cancelProximityCallout(): void {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
}
