const REF_STORAGE_KEY = "tp_ref";
const BANNER_DISMISS_KEY = "tp_early_reporter_banner_dismissed";

export function inviteUrlForCode(code: string): string {
  if (typeof window === "undefined") {
    return `https://trooperping.com/?ref=${encodeURIComponent(code)}`;
  }
  const origin = window.location.origin || "https://trooperping.com";
  return `${origin}/?ref=${encodeURIComponent(code)}`;
}

export function readStoredRef(): string | null {
  try {
    const value = window.localStorage.getItem(REF_STORAGE_KEY);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export function storeRef(code: string): void {
  try {
    if (!window.localStorage.getItem(REF_STORAGE_KEY)) {
      window.localStorage.setItem(REF_STORAGE_KEY, code);
    }
  } catch {
    /* private mode */
  }
}

export function bannerWasDismissed(): boolean {
  try {
    return window.localStorage.getItem(BANNER_DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissBanner(): void {
  try {
    window.localStorage.setItem(BANNER_DISMISS_KEY, "1");
  } catch {
    /* private mode */
  }
}

function isAppleMobile(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPhone|iPod|iPad/.test(ua)) return true;
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback below */
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.left = "-9999px";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export async function shareInviteLink(url: string): Promise<"shared" | "copied" | "failed"> {
  if (isAppleMobile() && typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: "TrooperPing",
        text: "Live trooper sightings for drivers. Join me on TrooperPing.",
        url,
      });
      return "shared";
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return "failed";
    }
  }
  const copied = await copyText(url);
  return copied ? "copied" : "failed";
}
