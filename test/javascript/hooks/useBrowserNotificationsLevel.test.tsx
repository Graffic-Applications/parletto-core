/**
 * PCORE-228: in an "Only mentions" channel a plain message shows no desktop
 * notification, a mention (direct, @channel/@here or a group) still does.
 * A pause (PCORE-220) wins over every level.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { useBrowserNotifications } from "../../../app/javascript/react/lib/hooks/useBrowserNotifications";
import { BrowserNotifications } from "../../../app/javascript/react/lib/utils/browserNotifications";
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
  BrowserNotifications.setPausedUntil(null);
  Object.defineProperty(document, "visibilityState", { writable: true, value: "visible" });
});

const payload = (overrides: Partial<NotificationData>): NotificationData => ({
  type: "new_message",
  channel_id: 5,
  channel_name: "release-planning",
  channel_kind: "public_channel",
  sender_name: "Ana",
  message_preview: "Shipping today",
  ...overrides,
});

describe("desktop notifications by channel notification level", () => {
  it("fires for a plain message in an All messages channel", () => {
    handle(payload({ notification_level: "all" }));
    expect(NotificationMock).toHaveBeenCalledTimes(1);
  });

  it("does not fire for a plain message in an Only mentions channel", () => {
    handle(payload({ notification_level: "mentions" }));
    expect(NotificationMock).not.toHaveBeenCalled();
  });

  it("fires for a mention in an Only mentions channel", () => {
    handle(payload({ type: "mention", is_mention: true, notification_level: "mentions" }));
    expect(NotificationMock).toHaveBeenCalledTimes(1);
    expect(NotificationMock.mock.calls[0][0]).toBe("Ana mentioned you in release-planning");
  });

  it("fires for a reply in a followed thread in an Only mentions channel", () => {
    handle(payload({ type: "thread_reply", root_message_id: 12, notification_level: "mentions" }));
    expect(NotificationMock).toHaveBeenCalledTimes(1);
  });

  it("fires nothing while notifications are paused, mentions included", () => {
    BrowserNotifications.setPausedUntil(new Date(Date.now() + 60 * 60 * 1000));
    handle(payload({ type: "mention", notification_level: "mentions" }));
    handle(payload({ notification_level: "all" }));
    expect(NotificationMock).not.toHaveBeenCalled();
  });
});
