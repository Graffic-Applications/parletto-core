/**
 * PCORE-130: scrolling to the top of a channel loads the previous page
 * (before_id) from a sentinel that is rendered while there is more history,
 * in the normal view and after a message link loaded the history around a
 * message.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageList } from "../../../app/javascript/react/components/messages/MessageList";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";
import { LOG_QUIET_MS } from "../../../app/javascript/react/lib/hooks/useLogLive";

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

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ markAsRead: () => {} }),
  useNotificationSubscription: () => {},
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

// The sentinel counts as in view while it is mounted and mockSentinelVisible
// is set; rerender() re-evaluates it like a real intersection change would
let mockSentinelVisible = false;
let mockSentinelMounted = false;
jest.mock("react-intersection-observer", () => ({
  useInView: () => ({
    ref: (el: HTMLElement | null) => {
      mockSentinelMounted = !!el;
    },
    inView: mockSentinelVisible && mockSentinelMounted,
  }),
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id} />
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = messagesService.index as jest.Mock;
const around = messagesService.around as jest.Mock;

const page = (ids: number[]) => ids.map((id) => ({ id }) as Message);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

describe("MessageList older messages", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (props: { linkedMessageId?: number } = {}) =>
    act(() => {
      root.render(
        <MessageList
          channelId={1}
          currentUserId={1}
          ariaLabel="Messages in #General"
          {...props}
        />
      );
    });

  const sentinel = () =>
    container.querySelector('[data-testid="older-messages-sentinel"]');
  const ids = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]")).map(
      (el) => Number(el.dataset.messageId)
    );

  // Scroll the sentinel into view: it re-renders so useInView reports it.
  // Unless it stays in view, the prepended page then pushes it out of view.
  const scrollToTop = async (
    props: { linkedMessageId?: number } = {},
    { stayInView = false } = {}
  ) => {
    mockSentinelVisible = true;
    render(props);
    mockSentinelVisible = stayInView;
    await flush();
  };

  beforeEach(() => {
    mockSentinelVisible = false;
    mockSentinelMounted = false;
    index.mockReset().mockImplementation((_channelId: number, beforeId?: number) => {
      if (beforeId === undefined) {
        return Promise.resolve({
          success: true,
          messages: page(range(41, 60)),
          has_more: true,
          oldest_id: 41,
        });
      }
      if (beforeId === 41) {
        return Promise.resolve({
          success: true,
          messages: page(range(21, 40)),
          has_more: true,
          oldest_id: 21,
        });
      }
      return Promise.resolve({
        success: true,
        messages: page(range(1, 20)),
        has_more: false,
        oldest_id: 1,
      });
    });
    around.mockReset();
    mockScrollDelayed.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("renders the sentinel while there is more history and loads the previous page from it", async () => {
    render();
    await flush();

    expect(sentinel()).not.toBeNull();
    expect(index).toHaveBeenCalledTimes(1);
    expect(index).toHaveBeenCalledWith(1, undefined);

    await scrollToTop();

    expect(index).toHaveBeenCalledWith(1, 41);
    expect(ids()).toEqual(range(21, 60));
  });

  it("pages through to the start of the channel and then removes the sentinel", async () => {
    render();
    await flush();
    await scrollToTop({}, { stayInView: true });
    await flush();

    expect(index.mock.calls).toEqual([
      [1, undefined],
      [1, 41],
      [1, 21],
    ]);
    expect(ids()).toEqual(range(1, 60));
    expect(sentinel()).toBeNull();
  });

  it("does not request the same page twice while it is loading", async () => {
    render();
    await flush();

    const older = deferred<unknown>();
    index.mockImplementationOnce(() => older.promise);
    await scrollToTop({}, { stayInView: true });
    // More intersection updates while the page is in flight
    render();
    render();
    await flush();

    expect(index).toHaveBeenCalledTimes(2);
    expect(sentinel()?.textContent).toBe("Loading older messages...");

    mockSentinelVisible = false;
    await act(async () =>
      older.resolve({
        success: true,
        messages: page(range(21, 40)),
        has_more: true,
        oldest_id: 21,
      })
    );
    await flush();

    expect(index).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(range(21, 60));
    expect(sentinel()?.textContent).toBe("");
  });

  // PCORE-189: the list is a role="log" live region; only live messages
  // should be read out, not a page of history scrolled into view
  it("is a log named after the conversation that stays quiet while an older page loads", async () => {
    render();
    await flush();
    const list = container.querySelector<HTMLElement>("#messages")!;

    expect(list.getAttribute("role")).toBe("log");
    expect(list.getAttribute("aria-label")).toBe("Messages in #General");
    expect(list.getAttribute("aria-live")).toBe("polite");

    const older = deferred<unknown>();
    index.mockImplementationOnce(() => older.promise);
    await scrollToTop();

    expect(list.getAttribute("aria-live")).toBe("off");

    await act(async () =>
      older.resolve({
        success: true,
        messages: page(range(21, 40)),
        has_more: true,
        oldest_id: 21,
      })
    );
    await flush();

    // Still off once the page is in the DOM, so it isn't announced
    expect(ids()).toEqual(range(21, 60));
    expect(list.getAttribute("aria-live")).toBe("off");

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, LOG_QUIET_MS + 50));
    });

    expect(list.getAttribute("aria-live")).toBe("polite");
  });

  it("keeps the scroll position when older messages are prepended", async () => {
    render();
    await flush();
    const list = container.querySelector<HTMLElement>("#messages")!;
    // jsdom has no layout: each loaded message adds 50px of height
    Object.defineProperty(list, "scrollHeight", {
      configurable: true,
      get: () => list.querySelectorAll("[data-message-id]").length * 50,
    });
    list.scrollTop = 10;
    mockScrollDelayed.mockReset();

    await scrollToTop();

    expect(list.scrollTop).toBe(10 + 20 * 50);
    expect(mockScrollDelayed).not.toHaveBeenCalled();
  });

  it("loads older messages after a message link loaded the history around a message", async () => {
    around.mockResolvedValue({
      success: true,
      messages: page(range(15, 35)),
      has_more: true,
      oldest_id: 15,
      has_newer: true,
      target_id: 25,
      target_thread_root_id: null,
    });
    index.mockResolvedValue({
      success: true,
      messages: page(range(1, 14)),
      has_more: false,
      oldest_id: 1,
    });

    render({ linkedMessageId: 25 });
    await flush();

    expect(around).toHaveBeenCalledWith(1, 25);
    expect(sentinel()).not.toBeNull();

    await scrollToTop({ linkedMessageId: 25 });

    expect(index).toHaveBeenCalledTimes(1);
    expect(index).toHaveBeenCalledWith(1, 15);
    expect(ids()).toEqual(range(1, 35));
    expect(sentinel()).toBeNull();
    expect(mockScrollDelayed).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Jump to latest messages");
  });
});
