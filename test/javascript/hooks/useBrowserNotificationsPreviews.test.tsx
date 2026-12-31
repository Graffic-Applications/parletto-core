/**
 * Someone who turned off "Include a preview of the message in each
 * notification" (PCORE-976) gets payloads with preview_hidden and no
 * message_preview: the browser notification says who wrote and where, as
 * their push does (NotificationPreview.hidden_body), never the text.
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

const shown = () => {
  expect(NotificationMock).toHaveBeenCalledTimes(1);
  const [title, options] = NotificationMock.mock.calls[0];
  return { title, body: options.body };
};

const hidden = { message_preview: null, preview_hidden: true };

describe("notifications without message previews", () => {
  it("says who posted in which channel", () => {
    handle(payload(hidden));
    expect(shown()).toEqual({
      title: "New message in release-planning",
      body: "New message from Ana in #release-planning",
    });
  });

  it("says only who wrote in a DM", () => {
    handle(payload({ ...hidden, channel_kind: "dm" }));
    expect(shown()).toEqual({ title: "Ana", body: "New message from Ana" });
  });

  it("keeps a mention's title with no text", () => {
    handle(payload({ ...hidden, type: "mention", is_mention: true, message_id: 31 }));
    expect(shown()).toEqual({
      title: "Ana mentioned you in release-planning",
      body: "New message from Ana in #release-planning",
    });
  });

  it("says a reply came in a thread", () => {
    handle(payload({ ...hidden, type: "thread_reply", root_message_id: 8 }));
    expect(shown().body).toBe("New reply from Ana in #release-planning");
  });

  it("leaves a document comment's text out", () => {
    handle({
      type: "document_comment_notification",
      organization_id: 7,
      channel_id: 5,
      document_id: 3,
      document_title: "Roadmap",
      thread_id: 4,
      sender_name: "Ana",
      preview_hidden: true,
    });
    expect(shown()).toEqual({
      title: "Ana commented on Roadmap",
      body: "New comment from Ana on Roadmap",
    });
  });

  it("still shows the text with previews on", () => {
    handle(payload({}));
    expect(shown().body).toBe("Ana: Shipping today");
  });
});
