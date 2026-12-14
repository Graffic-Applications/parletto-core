/**
 * A hidden tab on a device with push on gets both the in-app notification
 * and the Web Push for a message. Each in-app notification uses the tag
 * WebPushJob gives that message's push (mention-<message id> for a mention
 * outside a DM, thread-<root> for a reply, channel-<id> otherwise), so the
 * OS replaces one with the other and shows a single notification.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { useBrowserNotifications } from "../../../app/javascript/react/lib/hooks/useBrowserNotifications";
import { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/ThreadPanelContext", () => ({
  useThreadPanel: () => ({ openThreadId: null, channelId: null }),
}));

const NotificationMock = global.Notification as unknown as jest.Mock;

let handle: (data: NotificationData) => void;
const Harness = () => {
  handle = useBrowserNotifications().handleBrowserNotification;
  return null;
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  NotificationMock.mockClear();
  // The page is in the background and another channel is open
  Object.defineProperty(document, "visibilityState", { writable: true, value: "hidden" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MemoryRouter initialEntries={["/organizations/7/channels/99"]}>
        <Harness />
      </MemoryRouter>
    )
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Object.defineProperty(document, "visibilityState", { writable: true, value: "visible" });
});

const payload = (overrides: Partial<NotificationData>): NotificationData => ({
  type: "new_message",
  channel_id: 5,
  channel_name: "release-planning",
  channel_kind: "public_channel",
  sender_name: "Ana",
  message_preview: "Shipping today",
  notification_level: "all",
  ...overrides,
});

const shownTag = () => {
  expect(NotificationMock).toHaveBeenCalledTimes(1);
  return NotificationMock.mock.calls[0][1].tag;
};

describe("in-app notification tags match the Web Push", () => {
  it("tags a channel mention by its message, so the next post doesn't replace it", () => {
    handle(payload({ type: "mention", is_mention: true, message_id: 31 }));
    expect(shownTag()).toBe("mention-31");
    expect(NotificationMock.mock.calls[0][0]).toBe("Ana mentioned you in release-planning");
  });

  it("tags a mention in a DM by its channel, like every DM message", () => {
    handle(payload({ type: "mention", is_mention: true, message_id: 31, channel_kind: "dm" }));
    expect(shownTag()).toBe("channel-5");
  });

  it("tags a thread reply that mentions you by its message, titled as a mention", () => {
    handle(
      payload({ type: "thread_reply", root_message_id: 12, message_id: 40, is_mention: true })
    );
    expect(shownTag()).toBe("mention-40");
    expect(NotificationMock.mock.calls[0][0]).toBe("Ana mentioned you in release-planning");
    expect(NotificationMock.mock.calls[0][1].body).toBe("Shipping today");
  });

  it("tags a plain channel message by its channel", () => {
    handle(payload({}));
    expect(shownTag()).toBe("channel-5");
  });

  it("tags a DM message by its channel", () => {
    handle(payload({ channel_kind: "dm" }));
    expect(shownTag()).toBe("channel-5");
  });

  it("tags a thread reply by its root", () => {
    handle(payload({ type: "thread_reply", root_message_id: 12 }));
    expect(shownTag()).toBe("thread-12");
  });
});

// PCORE-617: the notification closes once its channel is read, however the
// user got there, and one from another channel stays
describe("closing notifications once read", () => {
  afterEach(() => NotificationMock.mockImplementation(() => ({ close: jest.fn() })));

  it("closes the channel's notification on notifications_read", async () => {
    NotificationMock.mockImplementation((_title: string, options: { tag?: string; data?: unknown }) => ({
      tag: options.tag,
      data: options.data,
      close: jest.fn(),
    }));
    handle(payload({ organization_id: 7, channel_id: 5, message_id: 31 }));
    handle(payload({ organization_id: 7, channel_id: 6, message_id: 32 }));
    const [read, other] = NotificationMock.mock.results.map((result) => result.value);

    await act(async () => {
      handle({ type: "notifications_read", organization_id: 7, channel_id: 5, up_to_message_id: 32 });
    });

    expect(read.close).toHaveBeenCalled();
    expect(other.close).not.toHaveBeenCalled();
  });
});
