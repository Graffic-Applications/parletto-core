// Opening offline (PCORE-879): the service worker keeps the last signed-in
// app page and its bundles, and serves them when the network fails
// (public/service-worker.js, same cache name). Signed-in pages register it;
// signing out drops what it kept, so the next person on this device can't
// open the last one's app offline.

export const OFFLINE_CACHE = "parletto-offline-v1";
const SERVICE_WORKER_URL = "/service-worker.js";

export function registerOfflineShell(): void {
  if (
    typeof window === "undefined" ||
    window.isSecureContext !== true ||
    !("serviceWorker" in navigator) ||
    document.body?.dataset.loggedIn !== "true"
  ) {
    return;
  }
  navigator.serviceWorker.register(SERVICE_WORKER_URL).catch(() => {
    // The app just doesn't open offline
  });
}

export function clearOfflineShell(): void {
  if (typeof window === "undefined" || !("caches" in window)) return;
  window.caches.delete(OFFLINE_CACHE).catch(() => {
    // Ignore storage errors
  });
}
