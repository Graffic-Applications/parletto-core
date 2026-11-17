/**
 * The thread panel opens with a "New replies" divider before the first
 * reply you had not seen (the thread read's first_new_reply_id, taken before
 * the panel marks the thread read), as the channel's "New messages" divider.
 * It stays while the panel is open, whatever loads around it.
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

describe("ThreadPanel New replies divider", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (props: {
    replies: Message[];
    firstNewReplyId?: number | null;
    hasMoreReplies?: boolean;
    oldestReplyId?: number | null;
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

  // The replies in order, with "new" where the divider is
  const rows = () =>
    Array.from(
      container.querySelectorAll<HTMLElement>(
        "[data-message-id], [data-unread-divider]"
      )
    )
      .map((el) =>
        el.hasAttribute("data-unread-divider")
          ? "new"
          : Number(el.dataset.messageId)
      )
      .filter((row) => row !== rootMessage.id);
  const dividers = () =>
    container.querySelectorAll<HTMLElement>("[data-unread-divider]");

  beforeEach(() => {
    thread.mockReset();
    (messagesService.markRead as jest.Mock).mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("puts a 'New replies' separator before the first new reply", async () => {
    render({ replies: page([2, 3, 4, 5]), firstNewReplyId: 4 });
    await flush();

    expect(rows()).toEqual([2, 3, "new", 4, 5]);
    const divider = dividers()[0];
    expect(divider.getAttribute("role")).toBe("separator");
    expect(divider.getAttribute("aria-label")).toBe("New replies");
    expect(divider.textContent).toBe("New replies");
  });

  it("shows no divider without new replies", async () => {
    render({ replies: page([2, 3]), firstNewReplyId: null });
    await flush();

    expect(rows()).toEqual([2, 3]);
    expect(dividers()).toHaveLength(0);
  });

  it("keeps the divider in place once the thread is marked read and older replies load", async () => {
    thread.mockResolvedValue({
      success: true,
      root_message: rootMessage,
      replies: page([2, 3]),
      has_more: false,
      oldest_id: 2,
    });
    render({
      replies: page([4, 5, 6]),
      firstNewReplyId: 5,
      hasMoreReplies: true,
      oldestReplyId: 4,
    });
    await flush();
    expect(messagesService.markRead).toHaveBeenCalledWith(5, 1);

    const loadOlder = Array.from(container.querySelectorAll("button")).find(
      (b) => /Load older replies/.test(b.textContent || "")
    ) as HTMLButtonElement;
    await act(async () => loadOlder.click());
    await flush();

    expect(rows()).toEqual([2, 3, 4, "new", 5, 6]);
  });
});
