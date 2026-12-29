"use client";

import { useEffect, useId, useRef, useState } from "react";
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
  return `tp-wx-magenta tp-wx-accent-${weather.condition}`;
}

function Mesh({
  night,
}: {
  night: boolean;
}) {
  return (
    <span className="tp-wx-mesh" aria-hidden>
      <span className="tp-wx-blob tp-wx-blob-a" />
      <span className="tp-wx-blob tp-wx-blob-b" />
      <span className="tp-wx-blob tp-wx-blob-c" />
      <span className="tp-wx-blob tp-wx-blob-accent" />
      {night && <span className="tp-wx-stars" />}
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
  const labelId = useId();
  const conditionLabel = shortConditionLabel(weather.condition);
  const alert = weather.alerts[0] ?? null;
  const nightStars =
    weather.condition === "clear-night" && weather.alertLevel === "none";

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
          <Mesh night={nightStars} />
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
            <Mesh night={nightStars} />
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
