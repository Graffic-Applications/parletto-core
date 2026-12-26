/**
 * Under the thread's root, a "1 reply" / "N replies" line (PCORE-768), as
 * in Slack: where the root ends and how long the thread is. It counts the
 * replies not deleted, the older ones not loaded yet too, and follows
 * replies arriving and being deleted.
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

let mockNotify: (data: { type: string }) => void = () => {};
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: { type: string }) => void) => {
    mockNotify = handler;
  },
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
  useThreadPanelUrl: () => ({ current: true }),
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
    <div data-message-id={message.id}>
      {message.deleted ? "This message was deleted" : message.content}
    </div>
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const thread = messagesService.thread as jest.Mock;

const rootMessage = { id: 1, channel_id: 5, content: "Root" } as Message;
const reply = (id: number, extra: Partial<Message> = {}) =>
  ({ id, channel_id: 5, thread_root_id: 1, content: `Reply ${id}`, ...extra }) as Message;
const page = (ids: number[]) => ids.map((id) => reply(id));
const SYNCED = "2026-11-16T20:00:00.000000Z";

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("ThreadPanel reply count divider", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (props: {
    replies: Message[];
    hasMoreReplies?: boolean;
    oldestReplyId?: number | null;
    olderReplyCount?: number;
    firstNewReplyId?: number | null;
  }) =>
    act(() => {
      root.render(
        <ThreadPanel
          channelId={5}
          rootMessage={rootMessage}
          syncedAt={SYNCED}
          currentUserId={1}
          organizationId={1}
          onClose={() => {}}
          {...props}
        />
      );
    });

  const divider = () =>
    container.querySelector<HTMLElement>("[data-reply-count-divider]");
  // The root, the dividers and the replies in order
  const rows = () =>
    Array.from(
      container.querySelectorAll<HTMLElement>(
        "[data-message-id], [role='separator']"
      )
    ).map((el) => el.dataset.messageId ?? el.getAttribute("aria-label"));

  const afterResponse = (extra: object = {}) => ({
    success: true,
    root_message: rootMessage,
    replies: [],
    has_more: false,
    oldest_id: null,
    newest_id: null,
    synced_at: SYNCED,
    ...extra,
  });

  beforeEach(() => {
    thread.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("puts 'N replies' between the root and the replies, before 'New replies'", async () => {
    render({ replies: page([2, 3, 4]), firstNewReplyId: 3 });
    await flush();

    expect(rows()).toEqual(["1", "3 replies", "2", "New replies", "3", "4"]);
    const line = divider()!;
    expect(line.getAttribute("role")).toBe("separator");
    expect(line.textContent).toBe("3 replies");
    expect(line.hasAttribute("data-unread-divider")).toBe(false);
  });

  it("says '1 reply' for one, and nothing without replies", async () => {
    render({ replies: page([2]) });
    await flush();
    expect(divider()!.textContent).toBe("1 reply");

    render({ replies: [] });
    await flush();
    expect(divider()).toBeNull();
    expect(container.querySelector("[role='separator']")).toBeNull();
  });

  it("counts up as a reply arrives", async () => {
    render({ replies: page([2]) });
    await flush();

    thread.mockResolvedValue(afterResponse({ replies: page([3]), newest_id: 3 }));
    act(() =>
      mockNotify({ type: "thread_reply", channel_id: 5, root_message_id: 1 } as never)
    );
    await flush();

    expect(divider()!.textContent).toBe("2 replies");
  });

  it("counts down as a reply is deleted, and goes when the last one is", async () => {
    render({ replies: page([2, 3]) });
    await flush();

    thread.mockResolvedValue(
      afterResponse({ changed: [reply(2, { content: "", deleted: true })] })
    );
    act(() =>
      mockNotify({ type: "message_delete", channel_id: 5, message_id: 2 } as never)
    );
    await flush();
    expect(divider()!.textContent).toBe("1 reply");

    thread.mockResolvedValue(
      afterResponse({ changed: [reply(3, { content: "", deleted: true })] })
    );
    act(() =>
      mockNotify({ type: "message_delete", channel_id: 5, message_id: 3 } as never)
    );
    await flush();
    expect(divider()).toBeNull();
  });

  it("counts the older replies not loaded yet, until they load", async () => {
    render({
      replies: page([60, 61]),
      hasMoreReplies: true,
      oldestReplyId: 60,
      olderReplyCount: 50,
    });
    await flush();
    expect(divider()!.textContent).toBe("52 replies");
    // Above "Load older replies"
    expect(divider()!.nextElementSibling?.textContent).toBe("Load older replies");

    thread.mockResolvedValue(
      afterResponse({
        replies: [...page([58]), reply(59, { deleted: true })],
        has_more: true,
        oldest_id: 58,
        older_reply_count: 48,
      })
    );
    const loadOlder = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Load older replies"
    ) as HTMLButtonElement;
    await act(async () => loadOlder.click());
    await flush();

    expect(thread).toHaveBeenCalledWith(5, 1, { beforeId: 60 });
    expect(divider()!.textContent).toBe("51 replies");
  });
});
