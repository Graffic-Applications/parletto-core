/**
 * A hidden tab on a device with push on gets both the in-app notification
 * and the Web Push for a message. Each in-app notification uses the tag
 * WebPushJob gives that message's push (thread-<root> for a reply,
 * channel-<id> otherwise), so the OS replaces one with the other and
 * shows a single notification.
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
  it("tags a channel mention like the push for a channel post", () => {
    handle(payload({ type: "mention", is_mention: true }));
    expect(shownTag()).toBe("channel-5");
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
