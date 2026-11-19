/**
 * The thread panel in the app: it fetches the replies missed while the
 * cable was down, closes when back leaves the thread's URL, and is what the
 * Android back button closes first.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { ThreadPanel } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanel";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";
import { handleShellBack } from "../../../app/javascript/react/lib/utils/shellBack";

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
    <div data-message-id={message.id} />
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const thread = messagesService.thread as jest.Mock;

const rootMessage = { id: 1, channel_id: 5 } as Message;
const page = (ids: number[]) =>
  ids.map((id) => ({ id, channel_id: 5, thread_root_id: 1 }) as Message);

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("ThreadPanel back and reconnect", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onClose = jest.fn();

  const replyIds = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]"))
      .map((el) => Number(el.dataset.messageId))
      .filter((id) => id !== rootMessage.id);

  beforeEach(() => {
    thread.mockReset();
    onClose.mockReset();
    mockNavigate.mockReset();
    mockPushed.current = true;
    window.history.replaceState({}, "", "/organizations/1/channels/5/threads/1");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <ThreadPanel
          channelId={5}
          rootMessage={rootMessage}
          replies={page([2, 3])}
          currentUserId={1}
          organizationId={1}
          onClose={onClose}
        />
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("fetches the replies after the newest one once the cable reconnects", async () => {
    thread.mockResolvedValue({
      success: true,
      root_message: rootMessage,
      replies: page([4]),
      has_more: false,
      newest_id: 4,
    });

    act(() => mockNotify({ type: "reconnected" }));
    await flush();

    expect(thread).toHaveBeenCalledWith(5, 1, { afterId: 3 });
    expect(replyIds()).toEqual([2, 3, 4]);
  });

  // The thread was read before the first subscription (PCORE-512)
  it("fetches the replies after the newest one once the cable first subscribes", async () => {
    thread.mockResolvedValue({
      success: true,
      root_message: rootMessage,
      replies: page([4]),
      has_more: false,
      newest_id: 4,
    });

    act(() => mockNotify({ type: "connected" }));
    await flush();

    expect(thread).toHaveBeenCalledWith(5, 1, { afterId: 3 });
    expect(replyIds()).toEqual([2, 3, 4]);
  });

  it("fetches them on opening when the cable subscribed while the thread was read", async () => {
    act(() => root.unmount());
    thread.mockResolvedValue({
      success: true,
      root_message: rootMessage,
      replies: page([4]),
      has_more: false,
      newest_id: 4,
    });
    root = createRoot(container);
    act(() => {
      root.render(
        <ThreadPanel
          channelId={5}
          rootMessage={rootMessage}
          replies={page([2, 3])}
          catchUpOnOpen
          currentUserId={1}
          organizationId={1}
          onClose={onClose}
        />
      );
    });
    await flush();

    expect(thread).toHaveBeenCalledTimes(1);
    expect(thread).toHaveBeenCalledWith(5, 1, { afterId: 3 });
    expect(replyIds()).toEqual([2, 3, 4]);
  });

  it("fetches nothing on opening otherwise", async () => {
    await flush();
    expect(thread).not.toHaveBeenCalled();
  });

  it("closes when back leaves the thread's URL", () => {
    window.history.replaceState({}, "", "/organizations/1/channels/5");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stays open on a popstate to its own URL", () => {
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("goes back to the channel's entry on the app's back button", () => {
    const back = jest.spyOn(window.history, "back").mockImplementation(() => {});

    expect(handleShellBack()).toBe(true);

    expect(back).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
    back.mockRestore();
  });

  it("replaces a thread opened from its URL with the channel on the app's back button", () => {
    mockPushed.current = false;
    const back = jest.spyOn(window.history, "back").mockImplementation(() => {});

    expect(handleShellBack()).toBe(true);

    expect(back).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith("/organizations/1/channels/5", {
      replace: true,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("is no longer closed by back once unmounted", () => {
    act(() => root.unmount());
    root = createRoot(container);
    expect(handleShellBack()).toBe(false);
  });
});
