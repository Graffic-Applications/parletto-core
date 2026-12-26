import { inNativeShell } from "./nativeShell";

/**
 * The installed web app's icon badge (Badging API): Chrome and Edge show it
 * on Parletto installed from the browser, on Android's home screen and on
 * the desktop. Nothing where the browser lacks the API, nor in the iOS and
 * Android apps, whose shell keeps their own (setNativeBadge). The service
 * worker sets the same badge from a push while Parletto is closed
 * (public/service-worker.js).
 */
export function setAppBadge(count: number): void {
  if (typeof navigator === "undefined" || !("setAppBadge" in navigator)) return;
  if (inNativeShell()) return;
  const badge = count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge();
  // Not installed, or the browser said no: nothing to do about it
  Promise.resolve(badge).catch(() => {});
}

/** Takes the badge off the installed web app's icon, as on signing out */
export function clearAppBadge(): void {
  setAppBadge(0);
}
