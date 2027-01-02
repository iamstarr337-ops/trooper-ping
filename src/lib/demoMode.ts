/**
 * Demo seed pings are for local/dev only.
 * Production stays empty unless DEMO_MODE is explicitly enabled.
 */

export function demoModeEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const flag = (env.DEMO_MODE || "").trim().toLowerCase();
  if (flag === "1" || flag === "true" || flag === "yes" || flag === "on") {
    return true;
  }
  if (flag === "0" || flag === "false" || flag === "no" || flag === "off") {
    return false;
  }
  return env.NODE_ENV !== "production";
}
