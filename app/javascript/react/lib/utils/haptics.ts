/**
 * A short haptic tick when a phone gesture lands (PCORE-859), as Slack's
 * apps give: the long press's sheet opening, a swipe to reply passing its
 * threshold, a pull to refresh let go past its own. In the iOS and Android
 * apps through @capacitor/haptics (called over the bridge, as nativePush
 * does: the page has no @capacitor/core); in a browser navigator.vibrate,
 * which Android Chrome has and iOS Safari doesn't. Off with the "Haptic
 * feedback" setting (per device, in localStorage) and while motion is
 * reduced. Never throws.
 */
import {
  readReducedMotionPreference,
  resolveReducedMotion,
  systemReducesMotion,
} from "./reducedMotion";

// "select" for a threshold crossed, "impact" for something that happened
export type HapticKind = "select" | "impact";

export const HAPTICS_STORAGE_KEY = "parletto:haptics";
const VIBRATE_MS = 10;
const PLUGIN = "Haptics";
const STYLES: Record<HapticKind, string> = { select: "LIGHT", impact: "MEDIUM" };

interface CapacitorBridge {
  PluginHeaders?: { name: string }[];
  nativePromise: (plugin: string, method: string, options?: object) => Promise<unknown>;
}

export function readHapticsEnabled(): boolean {
  try {
    return window.localStorage.getItem(HAPTICS_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function writeHapticsEnabled(enabled: boolean): void {
  try {
    if (enabled) {
      window.localStorage.removeItem(HAPTICS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(HAPTICS_STORAGE_KEY, "off");
    }
  } catch {
    // Storage blocked: nothing to keep it in
  }
}

// The shell's bridge, when this build has the Haptics plugin
const nativeHaptics = (): CapacitorBridge | null => {
  const capacitor = (window as unknown as { Capacitor?: CapacitorBridge })
    .Capacitor;
  return capacitor &&
    typeof capacitor.nativePromise === "function" &&
    capacitor.PluginHeaders?.some((header) => header.name === PLUGIN)
    ? capacitor
    : null;
};

export function hapticTick(kind: HapticKind): void {
  try {
    if (!readHapticsEnabled()) return;
    if (resolveReducedMotion(readReducedMotionPreference(), systemReducesMotion())) {
      return;
    }
    const native = nativeHaptics();
    if (native) {
      void native
        .nativePromise(PLUGIN, "impact", { style: STYLES[kind] })
        .catch(() => {});
      return;
    }
    navigator.vibrate?.(VIBRATE_MS);
  } catch {
    // A tick is never worth an error
  }
}
