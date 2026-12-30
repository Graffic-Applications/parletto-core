// Opening offline (PCORE-879): the service worker keeps the last signed-in
// app page and its bundles, and serves them when the network fails
// (public/service-worker.js, same cache name). Signed-in pages register it;
// signing out drops what it kept, so the next person on this device can't
// open the last one's app offline.

export const OFFLINE_CACHE = "parletto-offline-v1";
const SERVICE_WORKER_URL = "/service-worker.js";
const KEEP_OFFLINE_SHELL = "keep-offline-shell";
// Where the worker keeps bundles from (its OFFLINE_ASSET_PREFIXES)
const ASSET_PREFIXES = ["/vite", "/assets/"];

/**
 * Registers the worker on a signed-in page. `signedInHere` is a sign-in
 * that didn't load a page (the sign-in pages navigate client-side): the
 * layout still says signed out, and the worker hasn't seen a signed-in page.
 */
export function registerOfflineShell({
  signedInHere = false,
}: { signedInHere?: boolean } = {}): void {
  if (
    typeof window === "undefined" ||
    window.isSecureContext !== true ||
    !("serviceWorker" in navigator) ||
    (!signedInHere && document.body?.dataset.loggedIn !== "true")
  ) {
    return;
  }
  // A page the worker served is kept already. One it didn't (it is being
  // registered now, or the sign-in loaded no page) isn't, and the Android
  // and iOS apps may never load another before going offline (PCORE-892).
  const kept = !signedInHere && navigator.serviceWorker.controller !== null;
  navigator.serviceWorker
    .register(SERVICE_WORKER_URL)
    .then(() => (kept ? undefined : keepOfflineShell()))
    .catch(() => {
      // The app just doesn't open offline
    });
}

async function keepOfflineShell(): Promise<void> {
  const container = navigator.serviceWorker;
  await container.ready;
  // The worker claims the page once it is active
  const worker =
    container.controller ??
    (await new Promise<ServiceWorker | null>((resolve) => {
      container.addEventListener(
        "controllerchange",
        () => resolve(container.controller),
        { once: true }
      );
    }));
  worker?.postMessage({ type: KEEP_OFFLINE_SHELL, assets: loadedAssets() });
}

/**
 * The app's scripts and styles this page loaded, to keep them too (not
 * every link: the iOS startup images alone are dozens)
 */
function loadedAssets(): string[] {
  const urls = new Set<string>();
  document
    .querySelectorAll<HTMLScriptElement>("script[src]")
    .forEach((script) => urls.add(script.src));
  document
    .querySelectorAll<HTMLLinkElement>(
      'link[rel~="stylesheet"][href], link[rel="modulepreload"][href]'
    )
    .forEach((link) => urls.add(link.href));
  performance
    ?.getEntriesByType?.("resource")
    .forEach((entry) => urls.add(entry.name));
  return [...urls].filter((url) => {
    try {
      const parsed = new URL(url, window.location.href);
      return (
        parsed.origin === window.location.origin &&
        ASSET_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix))
      );
    } catch {
      return false;
    }
  });
}

export function clearOfflineShell(): void {
  if (typeof window === "undefined" || !("caches" in window)) return;
  window.caches.delete(OFFLINE_CACHE).catch(() => {
    // Ignore storage errors
  });
}
