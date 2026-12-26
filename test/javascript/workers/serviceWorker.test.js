/**
 * @jest-environment node
 */
// public/service-worker.js (plain JS, no build step) run in a fake worker
// scope: its push and notificationclick listeners, with fetch, the
// registration and the clients faked. "Mark as read" on a message's
// notification (PCORE-696) must make the Android app's requests (PCORE-693):
// the CSRF token from GET /api/v1/csrf_token, then the mark_read POST with it
// and the push's organization, and never open a window.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const ORIGIN = "https://app.example.com";
const SOURCE = readFileSync(join(__dirname, "../../../public/service-worker.js"), "utf8");

function loadWorker({ fetchImpl, navigator } = {}) {
  const listeners = {};
  const shown = [];
  const self = {
    location: { origin: ORIGIN },
    navigator,
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
    skipWaiting: jest.fn(),
    registration: {
      showNotification: jest.fn(async (title, options) => {
        shown.push({ title, ...options });
      }),
    },
    clients: {
      claim: jest.fn(),
      matchAll: jest.fn(async () => []),
      openWindow: jest.fn(async () => null),
    },
  };
  const fetch = jest.fn(
    fetchImpl ||
      (async (url) =>
        url === "/api/v1/csrf_token"
          ? new Response(JSON.stringify({ token: "csrf-123" }), { status: 200 })
          : new Response(null, { status: 204 }))
  );
  vm.runInNewContext(SOURCE, { self, fetch, URL, Response, caches: {}, console });

  // Fires an event and waits for what it handed to waitUntil
  const dispatch = async (type, event) => {
    const pending = [];
    listeners[type]({ ...event, waitUntil: (promise) => pending.push(promise) });
    await Promise.all(pending);
  };

  const push = (payload) =>
    dispatch("push", { data: { json: () => payload, text: () => JSON.stringify(payload) } });

  // The notification the browser hands back on a click: what was shown
  const click = (notification, action = "") =>
    dispatch("notificationclick", {
      action,
      notification: { ...notification, close: jest.fn() },
    });

  return { self, fetch, shown, listeners, push, click };
}

const channelPush = {
  title: "launch",
  body: "Ben Writer: Ship it",
  tag: "channel-5",
  url: "/organizations/2/channels/5?message=9",
  organization_id: 2,
  channel_id: 5,
  message_id: 9,
};

const threadPush = {
  ...channelPush,
  tag: "thread-7",
  url: "/organizations/2/channels/5/threads/7?message=9",
  thread_root_id: 7,
};

describe("service worker Mark as read", () => {
  it("adds the action to a message's push and keeps its ids", async () => {
    const worker = loadWorker();
    await worker.push(channelPush);

    expect(worker.shown).toHaveLength(1);
    const notification = worker.shown[0];
    expect(notification.actions).toEqual([{ action: "mark-read", title: "Mark as read" }]);
    expect(notification.data).toEqual({
      url: `${ORIGIN}/organizations/2/channels/5?message=9`,
      organization_id: 2,
      channel_id: 5,
      message_id: 9,
    });
  });

  it("shows no action on a push without the ids", async () => {
    const worker = loadWorker();
    await worker.push({ title: "Parletto", body: "Hi", url: "/" });

    expect(worker.shown[0].actions).toEqual([]);
    expect(worker.shown[0].data).toEqual({ url: `${ORIGIN}/` });
  });

  it("marks the channel read up to the message, with the CSRF token and organization, and opens nothing", async () => {
    const worker = loadWorker();
    await worker.push(channelPush);
    await worker.click(worker.shown[0], "mark-read");

    expect(worker.fetch).toHaveBeenCalledTimes(2);
    const [tokenUrl, tokenInit] = worker.fetch.mock.calls[0];
    expect(tokenUrl).toBe("/api/v1/csrf_token");
    expect(tokenInit.credentials).toBe("same-origin");
    expect(tokenInit.method).toBeUndefined();

    const [url, init] = worker.fetch.mock.calls[1];
    expect(url).toBe("/api/v1/channels/5/mark_read");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers["X-CSRF-Token"]).toBe("csrf-123");
    expect(init.headers["X-Parletto-Organization-Id"]).toBe("2");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ message_id: 9 });

    expect(worker.self.clients.openWindow).not.toHaveBeenCalled();
    expect(worker.self.clients.matchAll).not.toHaveBeenCalled();
    // Nothing shown again
    expect(worker.shown).toHaveLength(1);
  });

  it("marks a thread reply's thread read", async () => {
    const worker = loadWorker();
    await worker.push(threadPush);
    await worker.click(worker.shown[0], "mark-read");

    const [url, init] = worker.fetch.mock.calls[1];
    expect(url).toBe("/api/v1/channels/5/messages/7/mark_read");
    expect(init.headers["X-CSRF-Token"]).toBe("csrf-123");
    expect(init.headers["X-Parletto-Organization-Id"]).toBe("2");
    expect(worker.self.clients.openWindow).not.toHaveBeenCalled();
  });

  it("closes the notification before the requests answer", async () => {
    let answer;
    const worker = loadWorker({ fetchImpl: () => new Promise((resolve) => (answer = resolve)) });
    await worker.push(channelPush);
    const notification = { ...worker.shown[0], close: jest.fn() };
    const pending = [];
    worker.listeners.notificationclick({
      action: "mark-read",
      notification,
      waitUntil: (promise) => pending.push(promise),
    });

    expect(notification.close).toHaveBeenCalled();
    expect(pending).toHaveLength(1);
    answer(new Response(null, { status: 401 }));
    await Promise.all(pending);
  });

  it.each([
    ["signed out", async (url) =>
      url === "/api/v1/csrf_token" ? new Response(null, { status: 401 }) : new Response(null, { status: 204 })],
    ["a failed POST", async (url) =>
      url === "/api/v1/csrf_token"
        ? new Response(JSON.stringify({ token: "csrf-123" }), { status: 200 })
        : new Response(null, { status: 422 })],
    ["offline", async () => {
      throw new TypeError("Failed to fetch");
    }],
  ])("shows the notification again, silently, when %s", async (_case, fetchImpl) => {
    const worker = loadWorker({ fetchImpl });
    await worker.push(channelPush);
    await worker.click(worker.shown[0], "mark-read");

    expect(worker.shown).toHaveLength(2);
    const again = worker.shown[1];
    expect(again.title).toBe("launch");
    expect(again.body).toBe("Ben Writer: Ship it");
    expect(again.tag).toBe("channel-5");
    expect(again.silent).toBe(true);
    expect(again.data).toEqual(worker.shown[0].data);
    expect(again.actions).toEqual([{ action: "mark-read", title: "Mark as read" }]);
    expect(worker.self.clients.openWindow).not.toHaveBeenCalled();
  });

  it("opens the message on a click on the notification itself", async () => {
    const worker = loadWorker();
    await worker.push(channelPush);
    await worker.click(worker.shown[0]);

    expect(worker.fetch).not.toHaveBeenCalled();
    expect(worker.self.clients.openWindow).toHaveBeenCalledWith(
      `${ORIGIN}/organizations/2/channels/5?message=9`
    );
  });
});

// The installed app's icon badge (PCORE-726): the push's unread total, when
// it carries one
describe("service worker app badge", () => {
  const badgingNavigator = () => ({
    setAppBadge: jest.fn(async () => {}),
    clearAppBadge: jest.fn(async () => {}),
  });

  it("sets the badge to the push's count", async () => {
    const navigator = badgingNavigator();
    const worker = loadWorker({ navigator });
    await worker.push({ ...channelPush, badge: 4 });

    expect(navigator.setAppBadge).toHaveBeenCalledWith(4);
    expect(navigator.clearAppBadge).not.toHaveBeenCalled();
    expect(worker.shown).toHaveLength(1);
  });

  it("clears the badge at 0", async () => {
    const navigator = badgingNavigator();
    const worker = loadWorker({ navigator });
    await worker.push({ ...channelPush, badge: 0 });

    expect(navigator.clearAppBadge).toHaveBeenCalledTimes(1);
    expect(navigator.setAppBadge).not.toHaveBeenCalled();
  });

  it("leaves the badge alone on a push without a count", async () => {
    const navigator = badgingNavigator();
    const worker = loadWorker({ navigator });
    await worker.push(channelPush);
    await worker.push({ ...channelPush, badge: "3" });

    expect(navigator.setAppBadge).not.toHaveBeenCalled();
    expect(navigator.clearAppBadge).not.toHaveBeenCalled();
    expect(worker.shown).toHaveLength(2);
  });

  it("still shows the notification when the browser refuses the badge", async () => {
    const navigator = badgingNavigator();
    navigator.setAppBadge.mockRejectedValue(new Error("NotAllowedError"));
    const worker = loadWorker({ navigator });
    await worker.push({ ...channelPush, badge: 2 });

    expect(worker.shown).toHaveLength(1);
  });

  it("shows the notification in a browser without the Badging API", async () => {
    const worker = loadWorker({ navigator: {} });
    await worker.push({ ...channelPush, badge: 2 });

    expect(worker.shown).toHaveLength(1);
  });
});
