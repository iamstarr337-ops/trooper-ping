"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  Moon,
  Sun,
} from "lucide-react";
import {
  shortConditionLabel,
  type LocalWeather,
  type WeatherCondition,
} from "@/lib/weather";

interface WeatherWidgetProps {
  weather: LocalWeather;
  compact: boolean;
  navLive: boolean;
}

function WeatherIcon({
  condition,
  size,
}: {
  condition: WeatherCondition;
  size: number;
}) {
  const props = { size, strokeWidth: 2.1, "aria-hidden": true as const };
  switch (condition) {
    case "sunny":
      return <Sun {...props} />;
    case "clear-night":
      return <Moon {...props} />;
    case "cloudy":
      return <Cloud {...props} />;
    case "rain":
      return <CloudRain {...props} />;
    case "storm":
      return <CloudLightning {...props} />;
    case "snow":
      return <CloudSnow {...props} />;
    case "fog":
      return <CloudFog {...props} />;
  }
}

function HourIcon({
  condition,
  isDaytime,
}: {
  condition: WeatherCondition;
  isDaytime: boolean;
}) {
  if (condition === "cloudy" && !isDaytime) {
    return <CloudMoon size={14} strokeWidth={2.1} aria-hidden />;
  }
  return <WeatherIcon condition={condition} size={14} />;
}

function formatHour(startTime: string): string {
  const date = new Date(startTime);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(undefined, { hour: "numeric" });
}

function paletteClass(weather: LocalWeather): string {
  if (weather.alertLevel === "warning") return "tp-wx-warning";
  if (weather.alertLevel === "watch") return "tp-wx-watch";
  return `tp-wx-teal tp-wx-accent-${weather.condition}`;
}

const WX_GAP_PX = 8;

function mapShell(): HTMLElement | null {
  return document.querySelector(".tp-map-shell");
}

function chromeBottom(navLive: boolean): number | null {
  if (navLive) {
    const hud = document.querySelector(".tp-nav-top");
    if (!hud) return null;
    const kids = Array.from(hud.children) as HTMLElement[];
    if (kids.length === 0) return hud.getBoundingClientRect().bottom;
    return Math.max(...kids.map((kid) => kid.getBoundingClientRect().bottom));
  }
  const pills = document.querySelector("[data-tp-top-pills]");
  const social = document.querySelector("[data-tp-social-proof]");
  const bottoms: number[] = [];
  if (pills) bottoms.push(pills.getBoundingClientRect().bottom);
  if (social) bottoms.push(social.getBoundingClientRect().bottom);
  return bottoms.length > 0 ? Math.max(...bottoms) : null;
}

function clearWeatherLayoutVars() {
  const shell = mapShell();
  if (!shell) return;
  shell.style.removeProperty("--tp-wx-top");
  shell.style.removeProperty("--tp-below-wx");
}

function Discs({ grainId }: { grainId: string }) {
  return (
    <span className="tp-wx-scene" aria-hidden>
      <span className="tp-wx-disc tp-wx-disc-teal" />
      <span className="tp-wx-disc tp-wx-disc-peri" />
      <svg className="tp-wx-grain" aria-hidden>
        <filter id={grainId} x="0" y="0" width="100%" height="100%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.85"
            numOctaves="2"
            stitchTiles="stitch"
          />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#${grainId})`} />
      </svg>
    </span>
  );
}

export default function WeatherWidget({
  weather,
  compact,
  navLive,
}: WeatherWidgetProps) {
  const [open, setOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const labelId = useId();
  const conditionLabel = shortConditionLabel(weather.condition);
  const alert = weather.alerts[0] ?? null;
  const grainSafeId = labelId.replace(/:/g, "");
  const grainChipId = `tp-wx-grain-chip-${grainSafeId}`;
  const grainCardId = `tp-wx-grain-card-${grainSafeId}`;

  useEffect(() => {
    const sync = () => setPaused(document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const node = rootRef.current;
      if (node && event.target instanceof Node && node.contains(event.target)) {
        return;
      }
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [compact, navLive]);

  useLayoutEffect(() => {
    const shell = mapShell();
    const anchor = rootRef.current;
    if (!shell || !anchor) return;

    const publish = () => {
      const originTop = (
        anchor.offsetParent instanceof HTMLElement
          ? anchor.offsetParent
          : shell
      ).getBoundingClientRect().top;
      const chrome = chromeBottom(navLive);
      const top =
        chrome != null
          ? chrome - originTop + WX_GAP_PX
          : WX_GAP_PX;
      shell.style.setProperty("--tp-wx-top", `${Math.round(top)}px`);
      const chip = chipRef.current;
      if (chip) {
        const below = chip.getBoundingClientRect().bottom - originTop + WX_GAP_PX;
        shell.style.setProperty("--tp-below-wx", `${Math.round(below)}px`);
      }
    };

    publish();
    const observer = new ResizeObserver(publish);
    const watch = [
      document.querySelector("[data-tp-top-pills]"),
      document.querySelector("[data-tp-social-proof]"),
      document.querySelector(".tp-safe-top-stack"),
      document.querySelector(".tp-nav-top"),
      chipRef.current,
    ];
    for (const node of watch) {
      if (node) observer.observe(node);
    }
    const mutations = new MutationObserver(() => {
      const social = document.querySelector("[data-tp-social-proof]");
      if (social) observer.observe(social);
      publish();
    });
    const stack = document.querySelector(".tp-safe-top-stack");
    if (stack) mutations.observe(stack, { childList: true, subtree: true });
    window.addEventListener("resize", publish);
    window.visualViewport?.addEventListener("resize", publish);
    return () => {
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener("resize", publish);
      window.visualViewport?.removeEventListener("resize", publish);
      clearWeatherLayoutVars();
    };
  }, [navLive, compact, weather.alertLevel, open]);

  const surface = `${paletteClass(weather)} ${paused ? "tp-wx-paused" : ""}`;

  return (
    <div
      ref={rootRef}
      className={`tp-wx-anchor pointer-events-none ${navLive ? "is-nav" : ""}`}
    >
      {open && (
        <button
          type="button"
          aria-label="Close weather"
          className="pointer-events-auto fixed inset-0 z-[21] cursor-default bg-transparent"
          onClick={() => setOpen(false)}
        />
      )}
      <div className="pointer-events-auto relative z-[23]">
        <button
          ref={chipRef}
          type="button"
          aria-expanded={open}
          aria-controls={labelId}
          aria-label={`Local weather ${weather.tempF} degrees, ${
            alert ? alert.event : conditionLabel
          }`}
          onClick={() => setOpen((value) => !value)}
          className={`tp-wx-chip ${surface} ${compact ? "is-compact" : ""} ${
            weather.alertLevel === "warning" ? "is-warning" : ""
          }`}
        >
          <Discs grainId={grainChipId} />
          <span className="tp-wx-glass">
            <span className="tp-wx-icon">
              {weather.alertLevel !== "none" ? (
                <AlertTriangle
                  size={compact ? 14 : 16}
                  strokeWidth={2.2}
                  aria-hidden
                />
              ) : (
                <WeatherIcon
                  condition={weather.condition}
                  size={compact ? 14 : 16}
                />
              )}
            </span>
            <span className="tp-wx-temp">{weather.tempF}°</span>
            {!compact && (
              <span className="tp-wx-cond">
                {weather.alertLevel === "warning"
                  ? "Warning"
                  : weather.alertLevel === "watch"
                    ? "Watch"
                    : conditionLabel}
              </span>
            )}
          </span>
        </button>

        {open && (
          <div
            id={labelId}
            role="dialog"
            aria-label="Local weather details"
            className={`tp-wx-card ${surface}`}
          >
            <Discs grainId={grainCardId} />
            <div className="tp-wx-glass tp-wx-card-body">
              <div className="tp-wx-card-head">
                <WeatherIcon condition={weather.condition} size={22} />
                <div>
                  <p className="tp-wx-temp tp-wx-temp-lg">{weather.tempF}°</p>
                  <p className="tp-wx-cond">{weather.shortForecast}</p>
                </div>
              </div>
              {alert && (
                <p
                  className={`tp-wx-alert ${
                    weather.alertLevel === "warning"
                      ? "is-warning"
                      : weather.alertLevel === "watch"
                        ? "is-watch"
                        : ""
                  }`}
                >
                  <strong>{alert.event}.</strong> {alert.headline}
                  {alert.description ? ` ${alert.description}` : ""}
                </p>
              )}
              {weather.hourly.length > 0 && (
                <ol className="tp-wx-hours">
                  {weather.hourly.map((hour) => (
                    <li
                      key={
                        hour.startTime || `${hour.tempF}-${hour.shortForecast}`
                      }
                    >
                      <span>{formatHour(hour.startTime)}</span>
                      <HourIcon
                        condition={hour.condition}
                        isDaytime={hour.isDaytime}
                      />
                      <span className="tp-wx-temp">{hour.tempF}°</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
