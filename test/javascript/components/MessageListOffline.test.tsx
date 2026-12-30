/**
 * Opening a channel offline (PCORE-879): the list shows the newest page
 * last seen on this device, and the cable's first connect brings what was
 * posted, edited or deleted since. The newest page as shown is kept for
 * that when the channel is left.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageList } from "../../../app/javascript/react/components/messages/MessageList";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";
import { readCachedConversation } from "../../../app/javascript/react/lib/utils/organizationCache";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    index: jest.fn(),
    around: jest.fn(),
    after: jest.fn(),
    thread: jest.fn(),
  },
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

let mockNotify: (data: { type: string }) => void = () => {};
const mockMarkAsRead = jest.fn();
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ markAsRead: mockMarkAsRead }),
  useNotificationSubscription: (handler: (data: { type: string }) => void) => {
    mockNotify = handler;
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
    useNotificationHandlers: () => ({ handleNotification: () => {} }),
  };
});

const mockScrollDelayed = jest.fn();
jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: mockScrollDelayed }),
}));

// The older-messages sentinel never comes into view here
jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: false }),
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id}>
      {message.deleted ? "deleted" : message.content}
    </div>
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = messagesService.index as jest.Mock;
const after = messagesService.after as jest.Mock;

const page = (ids: number[]) => ids.map((id) => ({ id }) as Message);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });


describe("MessageList offline", () => {
  let container: HTMLDivElement;
  let root: Root;
  const syncedAt = "2026-12-29T10:00:00.000000Z";

  const ids = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]")).map(
      (el) => Number(el.dataset.messageId)
    );

  const mount = async () => {
    root = createRoot(container);
    act(() => {
      root.render(
        <MessageList channelId={1} currentUserId={1} ariaLabel="Messages in #General" />
      );
    });
    await flush();
  };

  // A visit while online leaves the newest page in the cache
  const visitOnline = async () => {
    index.mockResolvedValueOnce({
      success: true,
      messages: page(range(41, 60)),
      has_more: true,
      oldest_id: 41,
      synced_at: syncedAt,
    });
    await mount();
    act(() => root.unmount());
  };

  beforeEach(() => {
    window.localStorage.clear();
    index.mockReset();
    after.mockReset();
    mockMarkAsRead.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.restoreAllMocks();
  });

  it("keeps the newest page shown when the channel is left", async () => {
    await visitOnline();

    const cached = readCachedConversation(1, 1)!;
    expect(cached.messages.map((m) => m.id)).toEqual(range(41, 60));
    expect(cached.syncedAt).toBe(syncedAt);
    expect(cached.hasMore).toBe(true);
  });

  it("shows the cached messages when they can't load, and catches up on connect", async () => {
    await visitOnline();
    index.mockRejectedValue(new TypeError("Failed to fetch"));

    await mount();

    expect(ids()).toEqual(range(41, 60));
    expect(container.textContent).not.toContain("Loading messages");

    // Back online: posted, edited and deleted since the cached read
    after.mockResolvedValue({
      success: true,
      messages: page([61]),
      has_more: false,
      synced_at: "2026-12-29T11:00:00.000000Z",
      changed: [],
    });
    act(() => mockNotify({ type: "connected" }));
    await flush();

    expect(after).toHaveBeenCalledWith(1, 60, {
      changedSince: syncedAt,
      changedFromId: 41,
    });
    expect(ids()).toEqual(range(41, 61));
  });

  it("shows the cached messages at once when the device is offline", async () => {
    await visitOnline();
    jest.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    // The request never settles, as on a dead connection
    index.mockReturnValue(new Promise(() => {}));

    await mount();

    expect(ids()).toEqual(range(41, 60));
  });

  it("shows nothing it never loaded", async () => {
    index.mockRejectedValue(new TypeError("Failed to fetch"));

    await mount();

    expect(ids()).toEqual([]);
  });
});
