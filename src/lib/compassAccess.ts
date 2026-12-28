/** Permission memory and iOS request helpers for compass / motion sensors. */

export const COMPASS_PERMISSION_KEY = "trooperping_compass_permission";

export type CompassPermissionMemory = "granted" | "denied";

type PermissionResult = "granted" | "denied";

type PermissionRequester = {
  requestPermission?: () => Promise<PermissionResult>;
};

function storageGet(store: Storage, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(store: Storage, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch {
    /* private mode / blocked storage */
  }
}

export function readCompassPermission(): CompassPermissionMemory | null {
  if (typeof window === "undefined") return null;
  const value = storageGet(window.localStorage, COMPASS_PERMISSION_KEY);
  if (value === "granted" || value === "denied") return value;
  return null;
}

export function writeCompassPermission(value: CompassPermissionMemory): void {
  if (typeof window === "undefined") return;
  storageSet(window.localStorage, COMPASS_PERMISSION_KEY, value);
}

function permissionRequester(
  ctor: unknown
): PermissionRequester | undefined {
  if (!ctor || (typeof ctor !== "function" && typeof ctor !== "object")) {
    return undefined;
  }
  return ctor as PermissionRequester;
}

export function needsIosMotionPermission(): boolean {
  if (typeof window === "undefined") return false;
  const orientation = permissionRequester(window.DeviceOrientationEvent);
  const motion = permissionRequester(window.DeviceMotionEvent);
  return (
    typeof orientation?.requestPermission === "function" ||
    typeof motion?.requestPermission === "function"
  );
}

/**
 * Invoke iOS motion/orientation permission APIs immediately.
 * Must run synchronously inside a user-gesture handler — do not await first.
 */
export function invokeIosMotionPermissionRequests(): {
  orientation: Promise<PermissionResult> | null;
  motion: Promise<PermissionResult> | null;
} {
  if (typeof window === "undefined") {
    return { orientation: null, motion: null };
  }
  const orientationCtor = permissionRequester(window.DeviceOrientationEvent);
  const motionCtor = permissionRequester(window.DeviceMotionEvent);
  return {
    orientation:
      typeof orientationCtor?.requestPermission === "function"
        ? orientationCtor.requestPermission()
        : null,
    motion:
      typeof motionCtor?.requestPermission === "function"
        ? motionCtor.requestPermission()
        : null,
  };
}
