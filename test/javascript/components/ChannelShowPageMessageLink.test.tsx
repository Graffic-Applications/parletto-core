/**
 * PCORE-127: a message link (?message=:id on the channel or thread URL) loads
 * the history around the message, highlights it, and opens a reply's thread.
 * PCORE-139: jumping to the latest messages drops ?message= from the URL.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelShowPage } from "../../../app/javascript/react/components/pages/ChannelShowPage";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import { ApiError } from "../../../app/javascript/react/lib/api";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { show: jest.fn() },
}));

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

let mockNotificationHandler: ((data: unknown) => void) | undefined;
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ markAsRead: () => {}, releaseUnreadHold: () => {} }),
  useNotificationSubscription: (handler: (data: unknown) => void) => {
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
    useChannels: () => ({ data: [] }),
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

jest.mock("../../../app/javascript/react/components/layout/Header", () => ({
  Header: () => null,
}));
jest.mock("../../../app/javascript/react/components/messages/MessageForm", () => ({
  MessageForm: () => null,
}));
jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id} />
  ),
}));
jest.mock(
  "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanel",
  () => ({
    ThreadPanel: ({
      rootMessage,
      replies,
    }: {
      rootMessage: Message;
      replies: Message[];
    }) => (
      <div data-testid="thread-panel" data-root-id={rootMessage.id}>
        {replies.map((reply) => (
          <div key={reply.id} data-message-id={reply.id} />
        ))}
      </div>
    ),
  })
);

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const show = channelsService.show as jest.Mock;
const index = messagesService.index as jest.Mock;
const around = messagesService.around as jest.Mock;
const thread = messagesService.thread as jest.Mock;

const channel = {
  id: 1,
  name: "General",
  organization_id: 1,
  archived: false,
  membership: { muted: false },
};

const page = (ids: number[]) => ids.map((id) => ({ id }) as Message);

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

// The highlight keeps looking for the message while the thread panel renders
const waitForHighlight = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });

const highlighted = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-link-highlight]")).map(
    (el) => el.dataset.messageId
  );

// The current address and how it was reached (POP, PUSH or REPLACE)
const LocationProbe = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  return (
    <div
      data-testid="location"
      data-url={location.pathname + location.search}
      data-navigation-type={navigationType}
    />
  );
};

describe("ChannelShowPage message link", () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderAt = async (path: string) => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[path]}>
            <LocationProbe />
            <Routes>
              <Route
                path="/organizations/:organizationId/channels/:id"
                element={<ChannelShowPage />}
              />
              <Route
                path="/organizations/:organizationId/channels/:id/threads/:rootId"
                element={<ChannelShowPage />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();
    await flush();
  };

  beforeEach(() => {
    show.mockReset().mockResolvedValue({ success: true, channel });
    index.mockReset().mockResolvedValue({
      success: true,
      messages: page([83, 84, 85]),
      has_more: true,
      oldest_id: 83,
    });
    around.mockReset();
    thread.mockReset().mockImplementation((_channelId: number, id: number) =>
      Promise.resolve({
        success: true,
        root_message: { id } as Message,
        replies: page([id + 1, id + 2]),
      })
    );
    mockScrollDelayed.mockReset();
    mockNotificationHandler = undefined;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("loads the history around an old message and highlights it, without scrolling to the bottom", async () => {
    around.mockResolvedValue({
      success: true,
      messages: page([4, 5, 6]),
      has_more: true,
      oldest_id: 4,
      has_newer: true,
      target_id: 5,
      target_thread_root_id: null,
    });

    await renderAt("/organizations/1/channels/1?message=5");

    expect(around).toHaveBeenCalledWith(1, 5);
    expect(index).not.toHaveBeenCalled();
    expect(highlighted()).toEqual(["5"]);
    expect(mockScrollDelayed).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Jump to latest messages");
  });

  it("jumps to the newest page from an old message", async () => {
    around.mockResolvedValue({
      success: true,
      messages: page([4, 5, 6]),
      has_more: true,
      oldest_id: 4,
      has_newer: true,
      target_id: 5,
    });
    await renderAt("/organizations/1/channels/1?message=5");

    const jump = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Jump to latest messages"
    )!;
    await act(async () => jump.click());
    await flush();

    expect(index).toHaveBeenCalledWith(1, undefined);
    expect(container.querySelector('[data-message-id="85"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Jump to latest messages");
  });

  const location = () =>
    container.querySelector<HTMLElement>('[data-testid="location"]')!.dataset;

  it("drops ?message= from the URL, replacing the history entry, when jumping to the newest page", async () => {
    around.mockResolvedValue({
      success: true,
      messages: page([4, 5, 6]),
      has_more: true,
      oldest_id: 4,
      has_newer: true,
      target_id: 5,
    });
    await renderAt("/organizations/1/channels/1?message=5");
    expect(location().url).toBe("/organizations/1/channels/1?message=5");

    const jump = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Jump to latest messages"
    )!;
    await act(async () => jump.click());
    await flush();

    expect(location().url).toBe("/organizations/1/channels/1");
    expect(location().navigationType).toBe("REPLACE");
    // Only the newest page is loaded, the link isn't opened again
    expect(around).toHaveBeenCalledTimes(1);
    expect(index).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-message-id="85"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Jump to latest messages");
  });

  it("drops ?message= from the URL when sending your own message jumps to the newest page", async () => {
    around.mockResolvedValue({
      success: true,
      messages: page([4, 5, 6]),
      has_more: true,
      oldest_id: 4,
      has_newer: true,
      target_id: 5,
    });
    await renderAt("/organizations/1/channels/1?message=5");

    await act(async () =>
      mockNotificationHandler!({
        type: "new_message",
        channel_id: 1,
        message: { id: 86, user_id: 1, thread_root_id: null },
      })
    );
    await flush();

    expect(location().url).toBe("/organizations/1/channels/1");
    expect(location().navigationType).toBe("REPLACE");
    expect(index).toHaveBeenCalledWith(1, undefined);
    expect(container.textContent).not.toContain("Jump to latest messages");
  });

  it("keeps the thread in the URL when jumping to the newest page from a thread link", async () => {
    around.mockResolvedValue({
      success: true,
      messages: page([8, 9, 10]),
      has_more: true,
      oldest_id: 8,
      has_newer: true,
      target_id: 11,
      target_thread_root_id: 10,
    });
    await renderAt("/organizations/1/channels/1/threads/10?message=11");
    // PCORE-131: the thread was opened from the linked reply
    expect(thread).toHaveBeenCalledWith(1, 10, { around: 11 });

    const jump = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Jump to latest messages"
    )!;
    await act(async () => jump.click());
    await flush();

    expect(location().url).toBe("/organizations/1/channels/1/threads/10");
    expect(location().navigationType).toBe("REPLACE");
    expect(index).toHaveBeenCalledWith(1, undefined);
    // Dropping ?message= doesn't reload the open thread
    expect(thread).toHaveBeenCalledTimes(1);
    const panel = document.querySelector<HTMLElement>('[data-testid="thread-panel"]');
    expect(panel?.dataset.rootId).toBe("10");
  });

  it("opens a reply's thread and highlights the reply", async () => {
    around.mockResolvedValue({
      success: true,
      messages: page([9, 10, 11]),
      has_more: false,
      oldest_id: 9,
      has_newer: false,
      target_id: 12,
      target_thread_root_id: 10,
    });

    await renderAt("/organizations/1/channels/1?message=12");

    expect(thread).toHaveBeenCalledWith(1, 10, { around: 12 });
    const panel = document.querySelector<HTMLElement>('[data-testid="thread-panel"]');
    expect(panel?.dataset.rootId).toBe("10");
    await waitForHighlight();
    expect(highlighted()).toEqual(["12"]);
  });

  it("highlights the reply on a thread link without opening the thread twice", async () => {
    around.mockResolvedValue({
      success: true,
      messages: page([8, 9, 10]),
      has_more: false,
      oldest_id: 8,
      has_newer: false,
      target_id: 11,
      target_thread_root_id: 10,
    });

    await renderAt("/organizations/1/channels/1/threads/10?message=11");

    await waitForHighlight();
    expect(thread).toHaveBeenCalledTimes(1);
    // PCORE-131: the thread loads from the linked reply, wherever it is
    expect(thread).toHaveBeenCalledWith(1, 10, { around: 11 });
    expect(highlighted()).toEqual(["11"]);
  });

  it("falls back to the newest messages when the linked message is gone", async () => {
    around.mockRejectedValue(new ApiError("Not found", 404, {}));

    await renderAt("/organizations/1/channels/1?message=5");

    expect(index).toHaveBeenCalledWith(1, undefined);
    expect(container.querySelector('[data-message-id="85"]')).not.toBeNull();
    expect(highlighted()).toEqual([]);
  });

  it("ignores a message param that is not an id", async () => {
    await renderAt("/organizations/1/channels/1?message=abc");

    expect(around).not.toHaveBeenCalled();
    expect(index).toHaveBeenCalledWith(1, undefined);
  });
});
