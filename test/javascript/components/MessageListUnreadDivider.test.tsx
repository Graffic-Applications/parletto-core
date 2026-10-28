/**
 * PCORE-204: opening a channel with unread messages shows a "New messages"
 * separator before the first message from someone else created after the
 * read state captured on open, loading older pages up to it (or, past the
 * cap, "New messages above" at the top of the loaded history).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageList } from "../../../app/javascript/react/components/messages/MessageList";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { index: jest.fn(), around: jest.fn(), thread: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1 },
    issueAssetCookie: () => Promise.resolve(),
  }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 1 } }),
}));

let mockNotificationHandler: ((data: NotificationData) => void) | null = null;
const mockMarkUnread = jest.fn();
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ markAsRead: () => {}, markUnread: mockMarkUnread }),
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    mockNotificationHandler = handler;
  },
}));

jest.mock("../../../app/javascript/react/contexts/ThreadPanelContext", () => ({
  useThreadPanel: () => ({ openThread: () => {}, closeThread: () => {} }),
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => {
  const { useMessages } = jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useMessages"
  );
  return {
    useMessages,
    useOrganizationRole: () => ({ data: "member" }),
    useBrowserNotifications: () => ({ handleBrowserNotification: () => {} }),
    useNotificationHandlers: () => ({ handleNotification: () => {} }),
  };
});

const mockScrollDelayed = jest.fn();
jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: mockScrollDelayed }),
}));

jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: false }),
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({
    message,
    onMarkUnread,
  }: {
    message: Message;
    onMarkUnread?: (messageId: number) => void;
  }) => (
    <div data-message-id={message.id}>
      <button onClick={() => onMarkUnread?.(message.id)}>Mark unread</button>
    </div>
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = messagesService.index as jest.Mock;

const CURRENT_USER = 1;
const OTHER_USER = 2;
const START = Date.parse("2026-10-01T09:00:00Z");
// Message n was posted n minutes after START
const postedAt = (id: number) => new Date(START + id * 60_000).toISOString();
// Read up to message n (half a minute after it)
const readAfter = (id: number) => new Date(START + id * 60_000 + 30_000).toISOString();

let ownMessageIds = new Set<number>();
const message = (id: number) =>
  ({
    id,
    user_id: ownMessageIds.has(id) ? CURRENT_USER : OTHER_USER,
    created_at: postedAt(id),
  }) as Message;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

// Pages of 20, newest first: 981-1000, then 961-980 and so on down to 1
const NEWEST = 1000;
const pageBefore = (beforeId: number) => {
  const from = Math.max(1, beforeId - 20);
  return {
    success: true,
    messages: range(from, beforeId - 1).map(message),
    has_more: from > 1,
    oldest_id: from,
  };
};

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("MessageList unread divider", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (
    props: { lastReadAt?: string | null; readStateReady?: boolean } = {}
  ) =>
    act(() => {
      root.render(
        <MessageList
          channelId={1}
          currentUserId={CURRENT_USER}
          ariaLabel="Messages in #General"
          {...props}
        />
      );
    });

  const dividers = () =>
    Array.from(container.querySelectorAll<HTMLElement>('[role="separator"]'));
  // The id of the message the divider comes right before
  const dividerBefore = () => {
    const [divider] = dividers();
    return Number(
      (divider?.nextElementSibling as HTMLElement | null)?.dataset.messageId
    );
  };

  beforeEach(() => {
    ownMessageIds = new Set();
    mockNotificationHandler = null;
    index.mockReset().mockImplementation((_channelId: number, beforeId?: number) =>
      Promise.resolve(pageBefore(beforeId ?? NEWEST + 1))
    );
    mockScrollDelayed.mockReset();
    mockMarkUnread.mockReset().mockResolvedValue(undefined);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("puts a 'New messages' separator before the first unread message and does not scroll to the bottom", async () => {
    render({ lastReadAt: readAfter(990) });
    await flush();

    expect(dividers()).toHaveLength(1);
    const [divider] = dividers();
    expect(divider.getAttribute("aria-label")).toBe("New messages");
    expect(divider.textContent).toBe("New messages");
    expect(dividerBefore()).toBe(991);
    expect(index).toHaveBeenCalledTimes(1);
    expect(mockScrollDelayed).not.toHaveBeenCalled();
  });

  it("shows no separator and opens at the bottom when everything is read", async () => {
    render({ lastReadAt: readAfter(NEWEST) });
    await flush();

    expect(dividers()).toHaveLength(0);
    expect(mockScrollDelayed).toHaveBeenCalled();
  });

  it("shows no separator without a read state", async () => {
    render({ lastReadAt: null });
    await flush();

    expect(dividers()).toHaveLength(0);
    expect(mockScrollDelayed).toHaveBeenCalled();
  });

  it("skips the user's own messages", async () => {
    ownMessageIds = new Set([991, 992]);
    render({ lastReadAt: readAfter(990) });
    await flush();

    expect(dividerBefore()).toBe(993);
  });

  it("shows no separator when the only newer messages are the user's own", async () => {
    ownMessageIds = new Set(range(991, NEWEST));
    render({ lastReadAt: readAfter(990) });
    await flush();

    expect(dividers()).toHaveLength(0);
  });

  it("loads older pages up to the first unread message", async () => {
    render({ lastReadAt: readAfter(950) });
    await flush();
    await flush();
    await flush();

    expect(index.mock.calls).toEqual([
      [1, undefined],
      [1, 981],
      [1, 961],
    ]);
    expect(dividers()).toHaveLength(1);
    expect(dividerBefore()).toBe(951);
  });

  it("stops at 200 messages and puts 'New messages above' at the top", async () => {
    render({ lastReadAt: readAfter(10) });
    for (let i = 0; i < 12; i++) await flush();

    expect(index).toHaveBeenCalledTimes(10);
    expect(dividers()).toHaveLength(1);
    expect(dividers()[0].getAttribute("aria-label")).toBe("New messages above");
    expect(dividerBefore()).toBe(801);
  });

  it("waits for the read state before placing the separator", async () => {
    render({ lastReadAt: null, readStateReady: false });
    await flush();

    expect(dividers()).toHaveLength(0);
    expect(mockScrollDelayed).not.toHaveBeenCalled();

    render({ lastReadAt: readAfter(990), readStateReady: true });
    await flush();

    expect(dividerBefore()).toBe(991);
  });

  it("keeps the separator in place when the read state is reset and live messages arrive", async () => {
    render({ lastReadAt: readAfter(990) });
    await flush();

    render({ lastReadAt: readAfter(NEWEST) });
    await act(async () => {
      mockNotificationHandler!({
        type: "new_message",
        channel_id: 1,
        message: message(NEWEST + 1),
      } as NotificationData);
    });
    await flush();

    expect(dividers()).toHaveLength(1);
    expect(dividerBefore()).toBe(991);
    // The live message scrolls to the bottom as before
    expect(mockScrollDelayed).toHaveBeenCalled();
  });

  // PCORE-225
  it("moves the separator above a message marked unread, without scrolling", async () => {
    render({ lastReadAt: readAfter(NEWEST) });
    await flush();
    expect(dividers()).toHaveLength(0);
    mockScrollDelayed.mockReset();

    const markButton = container
      .querySelector('[data-message-id="990"]')!
      .querySelector("button")!;
    await act(async () => markButton.click());

    expect(mockMarkUnread).toHaveBeenCalledWith(1, 990);
    expect(dividers()).toHaveLength(1);
    expect(dividerBefore()).toBe(990);
    expect(mockScrollDelayed).not.toHaveBeenCalled();
  });

  it("leaves the separator where it was when marking unread fails", async () => {
    mockMarkUnread.mockRejectedValue(new Error("nope"));
    render({ lastReadAt: readAfter(995) });
    await flush();

    const markButton = container
      .querySelector('[data-message-id="990"]')!
      .querySelector("button")!;
    await act(async () => markButton.click());

    expect(dividerBefore()).toBe(996);
  });
});
