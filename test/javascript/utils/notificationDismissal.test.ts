/**
 * PCORE-617: once a channel, thread or organization is read, however the
 * user got there, the "notifications_read" broadcast closes the
 * notifications about it on this device: the ones the page showed, the Web
 * Push ones from the service worker, and the app's delivered native ones.
 * Others, and any for a message after the read, stay.
 */
import { BrowserNotifications } from "../../../app/javascript/react/lib/utils/browserNotifications";
import {
  dismissReadNotifications,
  isRead,
  targetFromTag,
  targetFromUrl,
} from "../../../app/javascript/react/lib/utils/notificationDismissal";

const NotificationMock = global.Notification as unknown as jest.Mock;
const origin = window.location.origin;

const link = (channel: number, message: number, thread?: number, org = 7) =>
  `/organizations/${org}/channels/${channel}${thread ? `/threads/${thread}` : ""}?message=${message}`;

const channelRead = { organization_id: 7, channel_id: 3, up_to_message_id: 100 };
const threadRead = { organization_id: 7, channel_id: 3, root_message_id: 40, up_to_message_id: 100 };
const organizationRead = { organization_id: 7, up_to_message_id: 100 };

describe("isRead", () => {
  it("a channel read covers the channel's messages, not its threads or later ones", () => {
    expect(isRead(targetFromUrl(link(3, 90)), channelRead)).toBe(true);
    expect(isRead(targetFromUrl(`${origin}${link(3, 100)}`), channelRead)).toBe(true);
    expect(isRead(targetFromUrl(link(3, 101)), channelRead)).toBe(false);
    expect(isRead(targetFromUrl(link(4, 90)), channelRead)).toBe(false);
    expect(isRead(targetFromUrl(link(3, 90, 40)), channelRead)).toBe(false);
    expect(isRead(targetFromUrl(link(3, 90, undefined, 8)), channelRead)).toBe(false);
  });

  it("a thread read covers that thread only", () => {
    expect(isRead(targetFromUrl(link(3, 90, 40)), threadRead)).toBe(true);
    expect(isRead(targetFromUrl(link(3, 90, 41)), threadRead)).toBe(false);
    expect(isRead(targetFromUrl(link(3, 90)), threadRead)).toBe(false);
    expect(isRead(targetFromUrl(link(3, 120, 40)), threadRead)).toBe(false);
  });

  it("Mark all read covers the organization's channels and threads", () => {
    expect(isRead(targetFromUrl(link(3, 90)), organizationRead)).toBe(true);
    expect(isRead(targetFromUrl(link(9, 90, 40)), organizationRead)).toBe(true);
    expect(isRead(targetFromUrl(link(3, 90, undefined, 8)), organizationRead)).toBe(false);
  });

  it("falls back on a channel's or thread's tag; a mention's tag or another link says too little", () => {
    expect(isRead(targetFromTag("channel-3"), channelRead)).toBe(true);
    expect(isRead(targetFromTag("thread-40"), threadRead)).toBe(true);
    expect(isRead(targetFromTag("thread-40"), channelRead)).toBe(false);
    expect(isRead(targetFromTag("channel-3"), organizationRead)).toBe(false);
    expect(isRead(targetFromTag("mention-90"), channelRead)).toBe(false);
    expect(isRead(targetFromUrl("/settings"), organizationRead)).toBe(false);
    expect(isRead(targetFromUrl(`https://elsewhere.example${link(3, 90)}`), channelRead)).toBe(false);
  });
});

describe("dismissReadNotifications", () => {
  const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");

  afterEach(() => {
    if (originalServiceWorker) Object.defineProperty(navigator, "serviceWorker", originalServiceWorker);
    else delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker;
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    jest.restoreAllMocks();
    NotificationMock.mockImplementation(() => ({ close: jest.fn() }));
  });

  it("closes the page's own notifications about what was read", async () => {
    NotificationMock.mockImplementation((_title: string, options: { tag?: string; data?: unknown }) => ({
      tag: options.tag,
      data: options.data,
      close: jest.fn(),
      addEventListener: jest.fn(),
    }));
    const read = BrowserNotifications.showNotification("#general", { tag: "channel-3", data: { url: link(3, 90) } })!;
    const thread = BrowserNotifications.showNotification("Thread", { tag: "thread-40", data: { url: link(3, 95, 40) } })!;

    await dismissReadNotifications(channelRead);

    expect(read.close).toHaveBeenCalled();
    expect(thread.close).not.toHaveBeenCalled();
  });

  it("closes the service worker's Web Push notifications about what was read", async () => {
    const shown = [
      { tag: "channel-3", data: { url: `${origin}${link(3, 90)}` }, close: jest.fn() },
      { tag: "mention-99", data: { url: `${origin}${link(3, 99)}` }, close: jest.fn() },
      { tag: "channel-3", data: { url: `${origin}${link(3, 130)}` }, close: jest.fn() },
      { tag: "channel-4", data: { url: `${origin}${link(4, 80)}` }, close: jest.fn() },
    ];
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: () => Promise.resolve({ getNotifications: () => Promise.resolve(shown) }) },
    });

    await dismissReadNotifications(channelRead);

    expect(shown.map((n) => n.close.mock.calls.length)).toEqual([1, 1, 0, 0]);
  });

  it("removes the app's delivered native notifications about what was read", async () => {
    jest.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 ParlettoApp/1.0");
    const delivered = [
      { id: "a", tag: "thread-40" }, // Android: the tag only
      { id: "b", data: { url: link(3, 95, 40), tag: "mention-95" } }, // iOS: url and tag
      { id: "c", tag: "thread-41" },
      { id: "d", data: { url: link(3, 150, 40) } },
    ];
    const calls: { method: string; options?: object }[] = [];
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      getPlatform: () => "android",
      PluginHeaders: [{ name: "PushNotifications" }],
      addListener: () => ({ remove: () => {} }),
      nativePromise: (_plugin: string, method: string, options?: object) => {
        calls.push({ method, options });
        return Promise.resolve(method === "getDeliveredNotifications" ? { notifications: delivered } : {});
      },
    };

    await dismissReadNotifications(threadRead);

    expect(calls.map((c) => c.method)).toEqual(["getDeliveredNotifications", "removeDeliveredNotifications"]);
    expect(calls[1].options).toEqual({ notifications: [delivered[0], delivered[1]] });
  });
});
