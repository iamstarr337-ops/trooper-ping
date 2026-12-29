"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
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

function ConditionGlyph({
  condition,
  alert,
  size,
}: {
  condition: WeatherCondition;
  alert?: boolean;
  size: number;
}) {
  const stroke = "rgba(225,232,255,0.92)";
  const fill = "rgba(225,232,255,0.22)";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden
      className="tp-wx-glyph"
      shapeRendering="geometricPrecision"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {alert ? (
        <>
          <path
            d="M16 5.5 28 26.5H4L16 5.5Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M16 13v6.2"
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="16" cy="22.4" r="1.15" fill={stroke} />
        </>
      ) : condition === "sunny" ? (
        <>
          <circle cx="16" cy="16" r="6.2" fill={fill} stroke={stroke} strokeWidth="1.6" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <path
              key={deg}
              d="M16 4.2v3.1"
              stroke={stroke}
              strokeWidth="1.6"
              strokeLinecap="round"
              transform={`rotate(${deg} 16 16)`}
            />
          ))}
        </>
      ) : condition === "clear-night" ? (
        <path
          d="M19.8 6.4A9.4 9.4 0 1 0 25.6 22 7.6 7.6 0 0 1 19.8 6.4Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      ) : condition === "cloudy" ? (
        <>
          <circle cx="12.2" cy="17.4" r="5.1" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="18.6" cy="15.2" r="6.2" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="21.4" cy="19.2" r="4.4" fill={fill} stroke={stroke} strokeWidth="1.5" />
        </>
      ) : condition === "rain" ? (
        <>
          <circle cx="12.4" cy="14.2" r="4.6" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="18.8" cy="13.2" r="5.6" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <path d="M11 22.2v3.4M16 21.4v4.2M21 22.2v3.4" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" />
        </>
      ) : condition === "storm" ? (
        <>
          <circle cx="12.4" cy="13.6" r="4.6" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="18.8" cy="12.6" r="5.6" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <path
            d="M16.8 18.2 13.6 24h3.1l-1.2 4.2 5.2-7.2h-3.2l1.3-2.8Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </>
      ) : condition === "snow" ? (
        <>
          <circle cx="12.4" cy="14" r="4.6" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="18.8" cy="13" r="5.6" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="11.4" cy="23.2" r="1.15" fill={stroke} />
          <circle cx="16" cy="24.4" r="1.15" fill={stroke} />
          <circle cx="20.6" cy="23.2" r="1.15" fill={stroke} />
        </>
      ) : (
        <>
          <path d="M7 13.5h18M5.5 17.5h21M8 21.5h16" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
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

function highLow(weather: LocalWeather): { high: number; low: number } {
  const temps = [weather.tempF, ...weather.hourly.map((hour) => hour.tempF)];
  return { high: Math.max(...temps), low: Math.min(...temps) };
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
  const grainRef = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    const svg = grainRef.current;
    const parent = svg?.parentElement;
    if (!svg || !parent) return;

    const paint = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const width = Math.max(1, Math.round(parent.clientWidth * dpr));
      const height = Math.max(1, Math.round(parent.clientHeight * dpr));
      svg.setAttribute("width", String(width));
      svg.setAttribute("height", String(height));
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    };

    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  return (
    <span className="tp-wx-scene" aria-hidden>
      <span className="tp-wx-disc tp-wx-disc-teal" />
      <span className="tp-wx-disc tp-wx-disc-peri" />
      <svg
        ref={grainRef}
        className="tp-wx-grain"
        aria-hidden
        preserveAspectRatio="none"
      >
        <filter
          id={grainId}
          x="0"
          y="0"
          width="100%"
          height="100%"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="1.85"
            numOctaves="3"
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
  const range = highLow(weather);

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
            <ConditionGlyph
              condition={weather.condition}
              alert={weather.alertLevel !== "none"}
              size={compact ? 18 : 22}
            />
            <span className="tp-wx-copy">
              <span className="tp-wx-temp">{weather.tempF}°</span>
              {!compact && (
                <>
                  <span className="tp-wx-cond">
                    {weather.alertLevel === "warning"
                      ? "Warning"
                      : weather.alertLevel === "watch"
                        ? "Watch"
                        : conditionLabel}
                  </span>
                  <span className="tp-wx-range">
                    H {range.high}° · L {range.low}°
                  </span>
                </>
              )}
            </span>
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
                <ConditionGlyph condition={weather.condition} size={28} />
                <div>
                  <p className="tp-wx-temp tp-wx-temp-lg">{weather.tempF}°</p>
                  <p className="tp-wx-cond">{weather.shortForecast}</p>
                  <p className="tp-wx-range">
                    H {range.high}° · L {range.low}°
                  </p>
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
                      <ConditionGlyph
                        condition={hour.condition}
                        size={16}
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
