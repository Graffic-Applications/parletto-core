/**
 * In-app browser notifications come from one subscription for the whole app
 * (BrowserNotificationsListener, next to the providers), not from the open
 * channel's MessageList. A hidden tab on the phone's sidebar screen, Unreads,
 * People or Settings showed none (PCORE-477). The channel or thread being
 * viewed still shows none, and an open channel doesn't show a second one.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import {
  ThreadPanelProvider,
  useThreadPanel,
} from "../../../app/javascript/react/contexts/ThreadPanelContext";
import { BrowserNotificationsListener } from "../../../app/javascript/react/lib/hooks/useBrowserNotifications";
import { MessageList } from "../../../app/javascript/react/components/messages/MessageList";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1 },
    setUser: jest.fn(),
    issueAssetCookie: () => Promise.resolve(),
  }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 1 } }),
}));

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
  disconnectConsumer: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    index: jest.fn(),
    around: jest.fn(),
    after: jest.fn(),
    thread: jest.fn(),
    markUnread: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => {
  const { useMessages } = jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useMessages"
  );
  return {
    useMessages,
    useOrganizationRole: () => ({ data: "member" }),
    useNotificationHandlers: () => ({ handleNotification: () => {} }),
  };
});

jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: () => {} }),
}));

jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: false }),
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id}>{message.content}</div>
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NotificationMock = global.Notification as unknown as jest.Mock;
const create = jest.fn();

let openThread: (channelId: number, rootMessageId: number) => void;
const ThreadPanelHandle = () => {
  openThread = useThreadPanel().openThread;
  return null;
};

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

let container: HTMLDivElement;
let root: Root;

const render = async (path: string, page: React.ReactNode = null) => {
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[path]}>
          <NotificationsProvider>
            <ThreadPanelProvider>
              <BrowserNotificationsListener />
              <ThreadPanelHandle />
              {page}
            </ThreadPanelProvider>
          </NotificationsProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )
  );
  await flush();
};

// A broadcast on the user's NotificationsChannel
const receive = (overrides: Partial<NotificationData>) => {
  const { received } = create.mock.calls[0][1] as {
    received: (data: unknown) => void;
  };
  act(() =>
    received({
      type: "new_message",
      channel_id: 5,
      channel_name: "general",
      channel_kind: "public_channel",
      sender_name: "Ana",
      message_preview: "Shipping today",
      notification_level: "all",
      message: { id: 300, channel_id: 5, user_id: 2, content: "Shipping today" },
      ...overrides,
    })
  );
};

beforeEach(() => {
  NotificationMock.mockClear();
  create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
  (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
  (messagesService.index as jest.Mock).mockResolvedValue({
    success: true,
    messages: [],
    has_more: false,
  });
  // The tab is in the background
  Object.defineProperty(document, "visibilityState", { writable: true, value: "hidden" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Object.defineProperty(document, "visibilityState", { writable: true, value: "visible" });
});

describe("in-app notifications on any page", () => {
  it.each([
    ["the organization's root (the sidebar on a phone)", "/organizations/1"],
    ["Unreads", "/organizations/1/unreads"],
    ["People", "/organizations/1/people"],
    ["Settings", "/settings/notifications"],
  ])("shows one with no channel open, on %s", async (_page, path) => {
    await render(path);

    receive({});

    expect(NotificationMock).toHaveBeenCalledTimes(1);
    expect(NotificationMock.mock.calls[0][0]).toBe("New message in general");
    expect(NotificationMock.mock.calls[0][1].tag).toBe("channel-5");
  });

  it("shows mentions, DMs and thread replies there too", async () => {
    await render("/organizations/1");

    receive({ type: "mention", is_mention: true });
    receive({ channel_id: 8, channel_kind: "dm" });
    receive({ type: "thread_reply", root_message_id: 12 });

    expect(NotificationMock.mock.calls.map((call) => call[1].tag)).toEqual([
      "channel-5",
      "channel-8",
      "thread-12",
    ]);
  });

  // The user's own post or reply, from this tab, another tab or device, or
  // sent later while the tab is in the background (PCORE-852)
  it.each([
    ["own_message", {}],
    ["own_thread_reply", { root_message_id: 12 }],
    ["channel_reply", { root_message_id: 12 }],
  ])("shows none for the user's own %s", async (type, fields) => {
    await render("/organizations/1");

    receive({ type, sender_name: "Me", ...fields, notification_level: undefined });

    expect(NotificationMock).not.toHaveBeenCalled();
  });

  it("shows none with the tab in front", async () => {
    Object.defineProperty(document, "visibilityState", { writable: true, value: "visible" });
    await render("/organizations/1");

    receive({});

    expect(NotificationMock).not.toHaveBeenCalled();
  });
});

describe("with a channel open", () => {
  const channelPage = (channelId: number) => (
    <MessageList channelId={channelId} currentUserId={1} ariaLabel="Messages" />
  );

  it("shows none for the channel being viewed", async () => {
    await render("/organizations/1/channels/5", channelPage(5));

    receive({});
    receive({ type: "mention", is_mention: true });

    expect(NotificationMock).not.toHaveBeenCalled();
  });

  it("shows one, not two, for another channel", async () => {
    await render("/organizations/1/channels/2", channelPage(2));

    receive({});

    expect(NotificationMock).toHaveBeenCalledTimes(1);
  });

  it("shows none for a reply in the open thread, and one for another thread", async () => {
    await render("/organizations/1/channels/5", channelPage(5));
    act(() => openThread(5, 12));

    receive({ type: "thread_reply", root_message_id: 12 });
    expect(NotificationMock).not.toHaveBeenCalled();

    receive({ type: "thread_reply", root_message_id: 13 });
    expect(NotificationMock).toHaveBeenCalledTimes(1);
    expect(NotificationMock.mock.calls[0][1].tag).toBe("thread-13");
  });

  it("shows none for a reply in a thread opened by URL", async () => {
    await render("/organizations/1/channels/5/threads/12", channelPage(5));

    receive({ type: "thread_reply", root_message_id: 12 });

    expect(NotificationMock).not.toHaveBeenCalled();
  });
});
