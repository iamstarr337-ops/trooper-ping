"use client";

interface VoiceAlertsToggleProps {
  enabled: boolean;
  onToggle: () => void;
}

/** Persistent HUD control. Muting silences chime and speech; banners stay visible. */
export default function VoiceAlertsToggle({
  enabled,
  onToggle,
}: VoiceAlertsToggleProps) {
  return (
    <button
      type="button"
      data-testid="voice-alerts-toggle"
      aria-pressed={enabled}
      aria-label={
        enabled
          ? "Voice alerts on. Tap to mute."
          : "Voice alerts muted. Tap to turn on."
      }
      onClick={onToggle}
      className={`tp-glass pointer-events-auto flex items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-extrabold shadow-lg ${
        enabled ? "text-white" : "text-zinc-300"
      }`}
    >
      <span aria-hidden>{enabled ? "🔊" : "🔇"}</span>
      {enabled ? "Voice On" : "Muted"}
    </button>
  );
}
