// Parletto's service worker: shows Web Push notifications while
// Parletto is closed, and takes in what another app shares to the installed
// app (the manifest's share_target). Plain JS with no build step, served
// from the origin root so its scope is the whole app, with Cache-Control:
// no-cache so a deploy's
// change is picked up on the browser's next update check
// (lib/middleware/public_file_cache_control.rb). It caches nothing for
// pages and touches only one fetch, the share target's POST /share.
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

// "Share to Parletto" (PCORE-688): the system share sheet POSTs the shared
// title, text, url and files to /share (public/site.webmanifest). They are
// kept in Cache Storage, never sent to the server from here, and the tab goes
// on to GET /share: the "Share to…" screen, through sign-in when signed out.
// That page (app/javascript/react/lib/utils/shareStash.ts) uploads the files
// through the composer's own upload, with the page's CSRF token.
const SHARE_PATH = "/share";
const SHARE_CACHE = "parletto-share";
// As the composer (app/javascript/react/lib/utils/attachmentLimits.ts): files
// past these are listed by name, without their bytes
const SHARE_MAX_FILES = 10;
const SHARE_MAX_FILE_SIZE = 50 * 1024 * 1024;

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "POST") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname !== SHARE_PATH) return;

  event.respondWith(stashShare(request));
});

async function stashShare(request) {
  try {
    const form = await request.formData();
    const text = (name) => {
      const value = form.get(name);
      return typeof value === "string" && value.trim() ? value.trim() : null;
    };
    // A new share replaces one that was never sent
    await caches.delete(SHARE_CACHE);
    const cache = await caches.open(SHARE_CACHE);
    const files = form.getAll("files").filter((file) => typeof file !== "string");
    const meta = { title: text("title"), text: text("text"), url: text("url"), files: [] };

    for (const [index, file] of files.entries()) {
      const entry = { name: file.name || "file", type: file.type || "", size: file.size, key: null };
      if (index < SHARE_MAX_FILES && file.size <= SHARE_MAX_FILE_SIZE) {
        entry.key = `/__share/files/${index}`;
        await cache.put(entry.key, new Response(file, {
          headers: { "Content-Type": file.type || "application/octet-stream" },
        }));
      }
      meta.files.push(entry);
    }
    await cache.put("/__share/meta", new Response(JSON.stringify(meta), {
      headers: { "Content-Type": "application/json" },
    }));
  } catch (_error) {
    // Storage full or a malformed POST: the screen opens with nothing to share
  }
  return Response.redirect(new URL(SHARE_PATH, self.location.origin).href, 303);
}
