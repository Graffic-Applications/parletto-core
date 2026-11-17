// Parletto's service worker: shows Web Push notifications while
// Parletto is closed. Plain JS with no build step, served from the origin root
// so its scope is the whole app, with Cache-Control: no-cache so a deploy's
// change is picked up on the browser's next update check
// (lib/middleware/public_file_cache_control.rb). It caches nothing and
// doesn't touch fetches.
//
// A push carries JSON: { title, body, tag, url }. The tag replaces an earlier
// notification with the same tag (one per channel or thread, and one per
// mention, as WebPushJob#payload_for sets it); url is a path in
// Parletto to open on click.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_error) {
    data = { body: event.data.text() };
  }

  event.waitUntil(
    self.registration.showNotification(data.title || "Parletto", {
      body: data.body || "",
      tag: data.tag || undefined,
      icon: "/android-chrome-192x192.png",
      badge: "/android-chrome-192x192.png",
      data: { url: sameOriginUrl(data.url) },
    })
  );
});

// Focus a Parletto tab already on that URL, or open one
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || sameOriginUrl("/");

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url === url);
      if (open) return open.focus();
      return self.clients.openWindow(url);
    })
  );
});

// Only paths in Parletto: a URL on another origin opens the dashboard instead
function sameOriginUrl(url) {
  try {
    const resolved = new URL(url || "/", self.location.origin);
    if (resolved.origin === self.location.origin) return resolved.href;
  } catch (_error) {
    // fall through
  }
  return new URL("/", self.location.origin).href;
}
