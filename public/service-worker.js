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
// Parletto to open on click. A message's push also has the ids its
// "Mark as read" action needs: organization_id, channel_id, message_id and,
// for a thread reply, thread_root_id. badge, the recipient's unread total,
// goes on the installed app's icon.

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
