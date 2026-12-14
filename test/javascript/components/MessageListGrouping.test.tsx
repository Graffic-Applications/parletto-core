/**
 * The channel list groups consecutive messages from the same person
 * (PCORE-606), and keeps doing so as live messages arrive at the bottom and
 * older pages are prepended at the top.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageList } from "../../../app/javascript/react/components/messages/MessageList";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";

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

let mockNotify: (data: Record<string, unknown>) => void = () => {};
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ markAsRead: () => {} }),
  useNotificationSubscription: (handler: (data: Record<string, unknown>) => void) => {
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

jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: () => {} }),
}));

let mockSentinelVisible = false;
jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: mockSentinelVisible }),
}));

// Each message shows the grouping it was given
jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({
    message,
    isContinuation,
    hasContinuation,
  }: {
    message: Message;
    isContinuation?: boolean;
    hasContinuation?: boolean;
  }) => (
    <div
      data-message-id={message.id}
      data-grouping={`${isContinuation ? "cont" : "head"}${hasContinuation ? "+" : ""}`}
    />
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = messagesService.index as jest.Mock;

const at = (minutes: number) =>
  new Date(2026, 11, 13, 10, minutes).toISOString();
const bea = { id: 2, name: "Bea" };
const cy = { id: 3, name: "Cy" };
const msg = (id: number, user: { id: number; name: string }, minutes: number) =>
  ({
    id,
    kind: "message",
    content: "<div>hi</div>",
    user_id: user.id,
    user,
    channel_id: 1,
    thread_root_id: null,
    created_at: at(minutes),
    updated_at: at(minutes),
  }) as unknown as Message;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("MessageList grouping", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (props: { lastReadAt?: string } = {}) =>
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

  const grouping = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-grouping]")).map(
      (el) => `${el.dataset.messageId}:${el.dataset.grouping}`
    );

  beforeEach(() => {
    mockSentinelVisible = false;
    index.mockReset().mockImplementation((_channelId: number, beforeId?: number) =>
      Promise.resolve(
        beforeId === undefined
          ? {
              success: true,
              messages: [msg(3, bea, 10), msg(4, bea, 11)],
              has_more: true,
              oldest_id: 3,
            }
          : {
              success: true,
              messages: [msg(1, cy, 7), msg(2, bea, 9)],
              has_more: false,
              oldest_id: 1,
            }
      )
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("groups a live message with the one before it", async () => {
    render();
    await flush();
    expect(grouping()).toEqual(["3:head+", "4:cont"]);

    act(() =>
      mockNotify({ type: "new_message", channel_id: 1, message: msg(5, bea, 12) })
    );
    expect(grouping()).toEqual(["3:head+", "4:cont+", "5:cont"]);

    act(() =>
      mockNotify({ type: "new_message", channel_id: 1, message: msg(6, cy, 12) })
    );
    expect(grouping()).toEqual(["3:head+", "4:cont+", "5:cont", "6:head"]);
  });

  it("joins a prepended page to the group at the top of the loaded history", async () => {
    render();
    await flush();

    mockSentinelVisible = true;
    render();
    mockSentinelVisible = false;
    await flush();

    expect(index).toHaveBeenCalledWith(1, 3);
    expect(grouping()).toEqual(["1:head", "2:head+", "3:cont+", "4:cont"]);
  });

  it("starts a new group at the New messages divider", async () => {
    render({ lastReadAt: new Date(2026, 11, 13, 10, 10, 30).toISOString() });
    await flush();

    expect(container.querySelector("[data-unread-divider]")).not.toBeNull();
    expect(grouping()).toEqual(["3:head", "4:head"]);
  });
});
