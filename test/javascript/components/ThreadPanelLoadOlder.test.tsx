/**
 * PCORE-131: the thread panel opens on the newest page of replies and shows a
 * "Load older replies" button while older ones remain; each click prepends
 * the page before the oldest loaded reply (before_id).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { ThreadPanel } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanel";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("react-router-dom", () => ({
  useNavigate: () => jest.fn(),
  useParams: () => ({}),
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    thread: jest.fn(),
    markRead: jest.fn(() => Promise.resolve({ success: true })),
    delete: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: () => {},
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => {
  const { useMessages } = jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useMessages"
  );
  return {
    useMessages,
    useNotificationHandlers: () => ({
      handleReactionUpdate: () => {},
      handleLinkPreview: () => {},
    }),
  };
});

jest.mock("../../../app/javascript/react/lib/hooks/useThreadPanelResize", () => ({
  useThreadPanelResize: () => ({ panelWidth: 400 }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useThreadPanelUrl", () => ({
  useThreadPanelUrl: () => {},
}));

jest.mock("../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanelHeader", () => ({
  ThreadPanelHeader: () => null,
}));

jest.mock("../../../app/javascript/react/components/messages/ThreadPanel/ThreadReplyForm", () => ({
  ThreadReplyForm: () => null,
}));

jest.mock("../../../app/javascript/react/components/dialogs/ImageDialog", () => ({
  ImageDialog: () => null,
}));

jest.mock("../../../app/javascript/react/components/dialogs/MessageEditDialog", () => ({
  MessageEditDialog: () => null,
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id} />
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const thread = messagesService.thread as jest.Mock;

const rootMessage = { id: 1, channel_id: 5 } as Message;
const page = (ids: number[]) =>
  ids.map((id) => ({ id, channel_id: 5, thread_root_id: 1 }) as Message);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("ThreadPanel older replies", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (props: {
    replies: Message[];
    hasMoreReplies: boolean;
    oldestReplyId: number | null;
  }) =>
    act(() => {
      root.render(
        <ThreadPanel
          channelId={5}
          rootMessage={rootMessage}
          currentUserId={1}
          organizationId={1}
          onClose={() => {}}
          {...props}
        />
      );
    });

  const replyIds = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]"))
      .map((el) => Number(el.dataset.messageId))
      .filter((id) => id !== rootMessage.id);
  const loadOlderButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) =>
      /Load older replies|Loading/.test(b.textContent || "")
    );

  beforeEach(() => {
    thread.mockReset().mockImplementation(
      (_channelId: number, _rootId: number, options: { beforeId?: number }) => {
        if (options?.beforeId === 61) {
          return Promise.resolve({
            success: true,
            root_message: rootMessage,
            replies: page(range(11, 60)),
            has_more: true,
            oldest_id: 11,
          });
        }
        if (options?.beforeId === 11) {
          return Promise.resolve({
            success: true,
            root_message: rootMessage,
            replies: page(range(2, 10)),
            has_more: false,
            oldest_id: 2,
          });
        }
        return Promise.reject(new Error(`unexpected ${JSON.stringify(options)}`));
      }
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("loads older pages until the thread is exhausted", async () => {
    render({ replies: page(range(61, 110)), hasMoreReplies: true, oldestReplyId: 61 });

    expect(replyIds()).toEqual(range(61, 110));

    await act(async () => loadOlderButton()!.click());
    await flush();

    expect(thread).toHaveBeenLastCalledWith(5, 1, { beforeId: 61 });
    expect(replyIds()).toEqual(range(11, 110));

    await act(async () => loadOlderButton()!.click());
    await flush();

    expect(thread).toHaveBeenLastCalledWith(5, 1, { beforeId: 11 });
    expect(replyIds()).toEqual(range(2, 110));
    expect(loadOlderButton()).toBeUndefined();
  });

  it("has no button when the whole thread is loaded", () => {
    render({ replies: page(range(2, 4)), hasMoreReplies: false, oldestReplyId: 2 });

    expect(replyIds()).toEqual([2, 3, 4]);
    expect(loadOlderButton()).toBeUndefined();
  });

  it("keeps the replies in view where they were when older ones are prepended", async () => {
    render({ replies: page(range(61, 110)), hasMoreReplies: true, oldestReplyId: 61 });
    const list = container.querySelector<HTMLElement>(".overflow-y-auto")!;
    // Each rendered message is 20px tall
    Object.defineProperty(list, "scrollHeight", {
      get: () => list.querySelectorAll("[data-message-id]").length * 20,
      configurable: true,
    });
    list.scrollTop = 0;

    await act(async () => loadOlderButton()!.click());
    await flush();

    // 50 replies were prepended above the ones in view
    expect(list.scrollTop).toBe(50 * 20);
  });
});
