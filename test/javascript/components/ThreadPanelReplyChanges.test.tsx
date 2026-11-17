/**
 * The thread panel shows another person's edit or delete of a loaded reply:
 * live, by reading just that reply's id range, and after the cable
 * reconnects, with the catch-up's changed_since read (PCORE-460). And of the
 * root, from the root_message every thread read returns (PCORE-461).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { ThreadPanel } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanel";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useParams: () => ({ organizationId: "1" }),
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

// Whether opening the panel pushed the thread's URL
const mockPushed = { current: true };
jest.mock("../../../app/javascript/react/lib/hooks/useThreadPanelUrl", () => ({
  useThreadPanelUrl: () => mockPushed,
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
const LATER = "2026-11-16T20:05:00.000000Z";

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("ThreadPanel reply edits and deletes", () => {
  let container: HTMLDivElement;
  let root: Root;

  const text = (id: number) =>
    container.querySelector(`[data-message-id="${id}"]`)?.textContent;
  const replyIds = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]"))
      .map((el) => Number(el.dataset.messageId))
      .filter((id) => id !== rootMessage.id);

  const afterResponse = (extra: object = {}) => ({
    success: true,
    root_message: rootMessage,
    replies: [],
    has_more: false,
    oldest_id: null,
    newest_id: null,
    synced_at: LATER,
    ...extra,
  });

  beforeEach(() => {
    thread.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <ThreadPanel
          channelId={5}
          rootMessage={rootMessage}
          replies={page([2, 3, 4])}
          syncedAt={SYNCED}
          currentUserId={1}
          organizationId={1}
          onClose={() => {}}
        />
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("reads just the edited reply's id range and updates it in place", async () => {
    thread.mockResolvedValue(
      afterResponse({ changed: [reply(3, { content: "Reply 3, edited", edited: true })] })
    );

    act(() => mockNotify({ type: "message_edit", channel_id: 5, message_id: 3 } as never));
    await flush();

    expect(thread).toHaveBeenCalledWith(5, 1, {
      afterId: 3,
      changes: { changedSince: SYNCED, changedFromId: 3 },
      limit: 1,
    });
    expect(text(3)).toBe("Reply 3, edited");
    expect(replyIds()).toEqual([2, 3, 4]);
  });

  it("shows a reply another person deleted as deleted", async () => {
    thread.mockResolvedValue(
      afterResponse({ changed: [reply(2, { content: "", deleted: true })] })
    );

    act(() => mockNotify({ type: "message_delete", channel_id: 5, message_id: 2 } as never));
    await flush();

    expect(text(2)).toBe("This message was deleted");
    expect(text(3)).toBe("Reply 3");
  });

  it("ignores edits of replies not loaded and in other channels", async () => {
    act(() => {
      mockNotify({ type: "message_edit", channel_id: 6, message_id: 1 } as never);
      mockNotify({ type: "message_edit", channel_id: 5, message_id: 99 } as never);
      mockNotify({ type: "message_delete", channel_id: 6, message_id: 3 } as never);
    });
    await flush();

    expect(thread).not.toHaveBeenCalled();
  });

  it("catches up the edits and deletes of the loaded replies after the cable reconnects", async () => {
    thread.mockResolvedValue(
      afterResponse({
        replies: page([5]),
        newest_id: 5,
        changed: [
          reply(2, { content: "Reply 2, edited" }),
          reply(4, { content: "", deleted: true }),
        ],
      })
    );

    act(() => mockNotify({ type: "reconnected" }));
    await flush();

    expect(thread).toHaveBeenCalledWith(5, 1, {
      afterId: 4,
      changes: { changedSince: SYNCED, changedFromId: 2 },
    });
    expect(replyIds()).toEqual([2, 3, 4, 5]);
    expect(text(2)).toBe("Reply 2, edited");
    expect(text(4)).toBe("This message was deleted");

    // The next catch-up starts from this read
    thread.mockClear();
    thread.mockResolvedValue(afterResponse({ changed: [] }));
    act(() => mockNotify({ type: "reconnected" }));
    await flush();
    expect(thread).toHaveBeenCalledWith(5, 1, {
      afterId: 5,
      changes: { changedSince: LATER, changedFromId: 2 },
    });
  });

  it("a reply notification alone doesn't ask for changes", async () => {
    thread.mockResolvedValue(afterResponse({ replies: page([5]), newest_id: 5 }));

    act(() => mockNotify({ type: "thread_reply", channel_id: 5, root_message_id: 1 } as never));
    await flush();

    expect(thread).toHaveBeenCalledWith(5, 1, { afterId: 4, changes: undefined });
  });

  it("loads the newest page again when more changed than one read returns", async () => {
    thread
      .mockResolvedValueOnce(afterResponse({ changed: page([2]), changed_has_more: true }))
      .mockResolvedValueOnce({
        success: true,
        root_message: rootMessage,
        replies: [reply(3, { content: "Fresh 3" }), reply(4)],
        has_more: true,
        oldest_id: 3,
        synced_at: LATER,
      });

    act(() => mockNotify({ type: "reconnected" }));
    await flush();
    await flush();

    expect(thread).toHaveBeenLastCalledWith(5, 1);
    expect(replyIds()).toEqual([3, 4]);
    expect(text(3)).toBe("Fresh 3");
  });

  it("shows another person's edit of the root, read with the replies after the newest", async () => {
    const editedRoot = { ...rootMessage, content: "Root, edited", edited: true };
    thread.mockResolvedValue(
      afterResponse({ root_message: editedRoot, replies: page([5]), newest_id: 5 })
    );

    act(() => mockNotify({ type: "message_edit", channel_id: 5, message_id: 1 } as never));
    await flush();

    expect(thread).toHaveBeenCalledWith(5, 1, { afterId: 4, changes: undefined });
    expect(text(1)).toBe("Root, edited");
    expect(replyIds()).toEqual([2, 3, 4, 5]);
  });

  it("shows the root another person deleted as deleted and closes the thread", async () => {
    thread.mockResolvedValue(
      afterResponse({ root_message: { ...rootMessage, content: "", deleted: true } })
    );

    act(() => mockNotify({ type: "message_delete", channel_id: 5, message_id: 1 } as never));
    await flush();

    expect(text(1)).toBe("This message was deleted");
    expect(
      container.querySelector('[data-testid="thread-closed-note"]')?.textContent
    ).toContain("closed to new replies");
    expect(text(3)).toBe("Reply 3");
  });

  it("catches up an edit of the root after the cable reconnects", async () => {
    thread.mockResolvedValue(
      afterResponse({ root_message: { ...rootMessage, content: "Root, edited offline" }, changed: [] })
    );

    act(() => mockNotify({ type: "reconnected" }));
    await flush();

    expect(text(1)).toBe("Root, edited offline");
  });

  it("keeps the root another thread's read returns out of the panel", async () => {
    thread.mockResolvedValue(
      afterResponse({ root_message: { id: 9, channel_id: 5, content: "Other root" } })
    );

    act(() => mockNotify({ type: "message_edit", channel_id: 5, message_id: 1 } as never));
    await flush();

    expect(text(1)).toBe("Root");
    expect(container.textContent).not.toContain("Other root");
  });
});
