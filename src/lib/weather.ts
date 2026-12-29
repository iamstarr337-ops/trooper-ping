/** Shared local-weather types and forecast classification. */

export type WeatherCondition =
  | "sunny"
  | "clear-night"
  | "cloudy"
  | "rain"
  | "storm"
  | "snow"
  | "fog";

export type WeatherAlertLevel = "none" | "watch" | "warning";

export interface WeatherHour {
  startTime: string;
  tempF: number;
  shortForecast: string;
  condition: WeatherCondition;
  isDaytime: boolean;
}

export interface WeatherAlert {
  event: string;
  severity: string;
  headline: string;
  description: string;
  level: Exclude<WeatherAlertLevel, "none"> | "advisory";
}

export interface LocalWeather {
  available: true;
  tempF: number;
  shortForecast: string;
  condition: WeatherCondition;
  isDaytime: boolean;
  hourly: WeatherHour[];
  alerts: WeatherAlert[];
  alertLevel: WeatherAlertLevel;
}

export interface WeatherUnavailable {
  available: false;
}

export type WeatherResponse = LocalWeather | WeatherUnavailable;

const GRID_STEP_DEG = 0.02;

/** ~2 km cache cell for NWS lookups. */
export function weatherGridKey(lat: number, lng: number): string {
  const gLat = Math.round(lat / GRID_STEP_DEG) * GRID_STEP_DEG;
  const gLng = Math.round(lng / GRID_STEP_DEG) * GRID_STEP_DEG;
  return `${gLat.toFixed(2)},${gLng.toFixed(2)}`;
}

export function weatherGridCenter(
  lat: number,
  lng: number
): { lat: number; lng: number } {
  const [gLat, gLng] = weatherGridKey(lat, lng).split(",").map(Number);
  return { lat: gLat, lng: gLng };
}

export function classifyForecast(
  shortForecast: string,
  isDaytime: boolean
): WeatherCondition {
  const text = shortForecast.toLowerCase();
  if (
    /\b(thunder|t-?storm|tstorm|storms?)\b/.test(text) ||
    text.includes("thunderstorm")
  ) {
    return "storm";
  }
  if (
    /\b(snow|sleet|ice|blizzard|flurr(?:y|ies)|wintry)\b/.test(text) ||
    text.includes("freezing")
  ) {
    return "snow";
  }
  if (/\b(rain|shower|drizzle|precip)\b/.test(text)) {
    return "rain";
  }
  if (/\b(fog|mist|haze|smoke)\b/.test(text)) {
    return "fog";
  }
  if (/\b(cloud|overcast|mostly cloudy|partly)\b/.test(text)) {
    return "cloudy";
  }
  if (/\b(sunny|clear|fair|hot)\b/.test(text)) {
    return isDaytime ? "sunny" : "clear-night";
  }
  return isDaytime ? "cloudy" : "clear-night";
}

export function shortConditionLabel(condition: WeatherCondition): string {
  switch (condition) {
    case "sunny":
      return "Sunny";
    case "clear-night":
      return "Clear";
    case "cloudy":
      return "Cloudy";
    case "rain":
      return "Rain";
    case "storm":
      return "Storms";
    case "snow":
      return "Snow";
    case "fog":
      return "Fog";
  }
}

export function classifyAlertLevel(event: string, severity: string): WeatherAlert["level"] {
  const name = event.toLowerCase();
  const sev = severity.toLowerCase();
  if (name.includes("warning") || sev === "extreme" || sev === "severe") {
    return "warning";
  }
  if (name.includes("watch")) {
    return "watch";
  }
  return "advisory";
}

export function summarizeAlertLevel(alerts: WeatherAlert[]): WeatherAlertLevel {
  if (alerts.some((alert) => alert.level === "warning")) return "warning";
  if (alerts.some((alert) => alert.level === "watch")) return "watch";
  return "none";
}

export function toFahrenheit(temp: number, unit: string | undefined): number {
  if ((unit || "F").toUpperCase() === "C") {
    return Math.round((temp * 9) / 5 + 32);
  }
  return Math.round(temp);
}
