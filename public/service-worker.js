// Parletto's service worker: shows Web Push notifications while
// Parletto is closed, and takes in what another app shares to the installed
// app (the manifest's share_target). Plain JS with no build step, served
// from the origin root so its scope is the whole app, with Cache-Control:
// no-cache so a deploy's
// change is picked up on the browser's next update check
// (lib/middleware/public_file_cache_control.rb). It takes the share
// target's POST /share, and keeps the last signed-in app page and its
// scripts and styles so the app opens offline (PCORE-879, below).
//
// A push carries JSON: { title, body, tag, url }. The tag replaces an earlier
// notification with the same tag (one per channel or thread, and one per
// mention, as WebPushJob#payload_for sets it); url is a path in
// Parletto to open on click. A message's push also has the ids its
// "Mark as read" action needs: organization_id, channel_id, message_id and,
// for a thread reply, thread_root_id. badge, the recipient's unread total,
// goes on the installed app's icon.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([self.clients.claim(), dropOldOfflineCaches()])
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_error) {
    data = { body: event.data.text() };
  }

  const ids = actionIds(data);
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || "Parletto", {
        body: data.body || "",
        tag: data.tag || undefined,
        icon: "/android-chrome-192x192.png",
        badge: "/android-chrome-192x192.png",
        data: { url: sameOriginUrl(data.url), ...ids },
        actions: ids ? [{ action: MARK_READ_ACTION, title: "Mark as read" }] : [],
      }),
      setAppBadge(data.badge),
    ])
  );
});

// The installed app's icon badge (PCORE-726): the recipient's unread total,
// which a push carries as badge (PushDelivery), as the open page sets it
// (app/javascript/react/lib/utils/appBadge.ts). A push without one, as from
// an older server, leaves the badge as it is; so does a browser without the
// Badging API.
function setAppBadge(count) {
  const nav = self.navigator;
  if (!nav || !("setAppBadge" in nav)) return Promise.resolve();
  if (!Number.isInteger(count) || count < 0) return Promise.resolve();
  const badge = count > 0 ? nav.setAppBadge(count) : nav.clearAppBadge();
  return Promise.resolve(badge).catch(() => {});
}

// Focus a Parletto tab already on that URL, or open one. "Mark as read"
// opens nothing.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === MARK_READ_ACTION) {
    event.waitUntil(markRead(event.notification));
    return;
  }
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

// "Mark as read" on a message's notification (PCORE-696), as on the Android
// app (PCORE-693, docs/mobile.md): the same endpoints, with the same auth.
// The session cookie goes along (same origin), and the CSRF token comes from
// GET /api/v1/csrf_token, as the page's meta tag would give it: no endpoint
// skips the CSRF check. A thread reply's push reads its thread
// (messages/:root/mark_read); any other push moves the channel's read point
// up to its message (channels/:id/mark_read), never back. The server then
// closes this notification on every other device too (notifications_read).
// The notification goes at once and comes back, silently, if the request
// fails, so the action can be tried again or the message opened.
const MARK_READ_ACTION = "mark-read";

// The ids a push carries for its actions (WebPushJob#action_ids), or null
// when it lacks them, as one from an older server does
function actionIds(data) {
  const id = (value) => (Number.isInteger(value) && value > 0 ? value : undefined);
  const ids = {
    organization_id: id(data.organization_id),
    channel_id: id(data.channel_id),
    message_id: id(data.message_id),
    thread_root_id: id(data.thread_root_id),
  };
  if (!ids.organization_id || !ids.channel_id || !ids.message_id) return null;
  if (!ids.thread_root_id) delete ids.thread_root_id;
  return ids;
}

async function markRead(notification) {
  const data = notification.data || {};
  const ids = actionIds(data);
  if (!ids) return;
  try {
    const tokenResponse = await fetch("/api/v1/csrf_token", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (!tokenResponse.ok) throw new Error(`csrf_token ${tokenResponse.status}`);
    const { token } = await tokenResponse.json();

    const channelPath = `/api/v1/channels/${ids.channel_id}`;
    const path = ids.thread_root_id
      ? `${channelPath}/messages/${ids.thread_root_id}/mark_read`
      : `${channelPath}/mark_read`;
    const response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-CSRF-Token": token,
        "X-Parletto-Organization-Id": String(ids.organization_id),
      },
      body: ids.thread_root_id ? "{}" : JSON.stringify({ message_id: ids.message_id }),
    });
    if (!response.ok) throw new Error(`mark_read ${response.status}`);
  } catch (_error) {
    // Signed out, offline or a server error: show it again, without a sound
    await self.registration.showNotification(notification.title, {
      body: notification.body,
      tag: notification.tag || undefined,
      icon: notification.icon,
      badge: notification.badge,
      data: data,
      actions: [{ action: MARK_READ_ACTION, title: "Mark as read" }],
      silent: true,
    });
  }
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

// Opening offline (PCORE-879). Pages and the app's scripts and styles
// always come from the network; what came back is kept, and only answers
// when the network fails (offline, or the server unreachable), so a deploy
// is never held back. The page kept is the last signed-in app page without
// a flash message; any page served signed out drops it, as signing out does
// from the page (app/javascript/react/lib/utils/offlineShell.ts, same
// cache name). The app then draws from this device's cache of the user's
// sidebar and conversations (lib/utils/organizationCache.ts) and catches up
// once back online. API answers are never kept here.
const OFFLINE_CACHE = "parletto-offline-v1";
const OFFLINE_SHELL_KEY = "/__offline/shell";
// Vite's bundles (/vite/assets in production) and the asset pipeline's
// (Tailwind, Action Text styles, favicons)
const OFFLINE_ASSET_PREFIXES = ["/vite", "/assets/"];
// Old bundles go once there are more than this (a deploy brings new ones)
const OFFLINE_MAX_ASSETS = 300;

function dropOldOfflineCaches() {
  return caches.keys().then((names) =>
    Promise.all(
      names
        .filter((name) => name.startsWith("parletto-offline") && name !== OFFLINE_CACHE)
        .map((name) => caches.delete(name))
    )
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(offlineNavigation(event));
  } else if (OFFLINE_ASSET_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(offlineAsset(event));
  }
});

async function offlineNavigation(event) {
  try {
    const response = await fetch(event.request);
    event.waitUntil(keepShell(response.clone()).catch(() => {}));
    return response;
  } catch (error) {
    const cached = await caches.match(OFFLINE_SHELL_KEY, { cacheName: OFFLINE_CACHE });
    if (cached) return cached;
    throw error;
  }
}

async function keepShell(response) {
  const type = response.headers.get("Content-Type") || "";
  if (!response.ok || response.redirected || response.type !== "basic" || !type.includes("text/html")) {
    return;
  }
  const html = await response.text();
  if (html.includes('data-logged-in="false"')) {
    await caches.delete(OFFLINE_CACHE);
    return;
  }
  // Not the app's layout, or a toast that would show again on every
  // offline launch
  if (
    !html.includes('data-logged-in="true"') ||
    !html.includes('data-toast-notice-value=""') ||
    !html.includes('data-toast-alert-value=""')
  ) {
    return;
  }
  // The text is already decoded: a compressed response's encoding and
  // length no longer describe it
  const headers = new Headers(response.headers);
  headers.delete("Content-Encoding");
  headers.delete("Content-Length");
  const cache = await caches.open(OFFLINE_CACHE);
  await cache.put(OFFLINE_SHELL_KEY, new Response(html, { status: response.status, headers }));
  await trimOfflineAssets(cache);
}

// A page this worker didn't serve (a sign-in without a page load, as the
// Android and iOS apps do, or the load that registered it) has nothing kept
// yet, and the apps may never load another one before going offline
// (PCORE-892). The page asks for it: the signed-in app page, which is the
// same layout at every path, and the bundles it already loaded.
const KEEP_OFFLINE_SHELL = "keep-offline-shell";
// The root renders the app's layout for a signed-in user, with no redirect
const OFFLINE_SHELL_SOURCE = "/";

self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== KEEP_OFFLINE_SHELL) return;
  event.waitUntil(keepOfflineShell(event.data.assets).catch(() => {}));
});

async function keepOfflineShell(assets) {
  const response = await fetch(new URL(OFFLINE_SHELL_SOURCE, self.location.origin).href, {
    credentials: "same-origin",
  });
  await keepShell(response);
  if (!(await caches.match(OFFLINE_SHELL_KEY, { cacheName: OFFLINE_CACHE }))) return;
  const urls = (Array.isArray(assets) ? assets : [])
    .filter((asset) => typeof asset === "string")
    .map((asset) => new URL(asset, self.location.origin))
    .filter(
      (url) =>
        url.origin === self.location.origin &&
        OFFLINE_ASSET_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))
    )
    .slice(0, OFFLINE_MAX_ASSETS);
  await Promise.all(
    urls.map(async (url) => {
      try {
        const asset = await fetch(url.href);
        if (asset.ok && asset.type === "basic") await keepAsset(url.href, asset);
      } catch (_error) {
        // That one isn't kept; the others still are
      }
    })
  );
}

async function offlineAsset(event) {
  const request = event.request;
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      event.waitUntil(keepAsset(request, response.clone()).catch(() => {}));
    }
    return response;
  } catch (error) {
    const cached = await caches.match(request, { cacheName: OFFLINE_CACHE });
    if (cached) return cached;
    throw error;
  }
}

async function keepAsset(request, response) {
  // Bundles hold no one's data: kept signed out too, until trimmed
  const cache = await caches.open(OFFLINE_CACHE);
  await cache.put(request, response);
}

async function trimOfflineAssets(cache) {
  const keys = (await cache.keys()).filter(
    (request) => new URL(request.url).pathname !== OFFLINE_SHELL_KEY
  );
  const extra = keys.length - OFFLINE_MAX_ASSETS;
  if (extra <= 0) return;
  // Oldest first, as they were added
  await Promise.all(keys.slice(0, extra).map((request) => cache.delete(request)));
}
