/**
 * Reduce motion: Match device follows prefers-reduced-motion, On always
 * reduces. Kept per device in localStorage, like the OS setting it mirrors.
 * The React layout sets data-reduced-motion on <html> before first paint;
 * useReducedMotion keeps it right afterwards. CSS (application.css) and
 * framer-motion (MotionConfig in App) both key on it.
 */
export type ReducedMotionPreference = "auto" | "on";

export const REDUCED_MOTION_OPTIONS: {
  value: ReducedMotionPreference;
  label: string;
}[] = [
  { value: "auto", label: "Match device" },
  { value: "on", label: "Reduce motion" },
];

// Read by the layout's inline script too: keep them the same
export const REDUCED_MOTION_STORAGE_KEY = "parletto:reduce-motion";
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

// Fired on window when this tab changes the setting
export const REDUCED_MOTION_CHANGE_EVENT = "parletto:reduce-motion-change";

export function isReducedMotionPreference(
  value: unknown
): value is ReducedMotionPreference {
  return value === "auto" || value === "on";
}

export function resolveReducedMotion(
  preference: ReducedMotionPreference,
  systemReduces: boolean
): boolean {
  return preference === "on" || systemReduces;
}

export function readReducedMotionPreference(): ReducedMotionPreference {
  try {
    const stored = window.localStorage.getItem(REDUCED_MOTION_STORAGE_KEY);
    return isReducedMotionPreference(stored) ? stored : "auto";
  } catch {
    return "auto";
  }
}

export function writeReducedMotionPreference(
  preference: ReducedMotionPreference
): void {
  try {
    if (preference === "auto") {
      window.localStorage.removeItem(REDUCED_MOTION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(REDUCED_MOTION_STORAGE_KEY, preference);
    }
  } catch {
    // Storage blocked: the choice still applies until the page reloads
  }
  window.dispatchEvent(new Event(REDUCED_MOTION_CHANGE_EVENT));
}

export function systemReducesMotion(): boolean {
  return typeof window.matchMedia === "function"
    ? window.matchMedia(REDUCED_MOTION_QUERY).matches
    : false;
}

/** Puts (or takes off) data-reduced-motion on <html> */
export function applyReducedMotion(
  reduced: boolean,
  root: HTMLElement = document.documentElement
): void {
  if (reduced) {
    root.dataset.reducedMotion = "";
  } else {
    delete root.dataset.reducedMotion;
  }
}

/** "smooth", or "auto" (a jump) while motion is reduced, for JS scrolls */
export function scrollBehavior(): ScrollBehavior {
  return document.documentElement.hasAttribute("data-reduced-motion")
    ? "auto"
    : "smooth";
}
