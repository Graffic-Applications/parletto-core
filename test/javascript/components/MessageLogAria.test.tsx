/**
 * PCORE-189: the message list was an unnamed pile of divs. Each list is now a
 * role="log" named after its conversation (the composer's name minus the
 * verb), and each message is an article named by its author and time.
 */
import React, { act, createRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { ThreadRepliesList } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadRepliesList";
import {
  composerLabel,
  messageListLabel,
  dmMessageListLabel,
  THREAD_LIST_LABEL,
} from "../../../app/javascript/react/lib/utils/composerLabel";
import { LOG_QUIET_MS } from "../../../app/javascript/react/lib/hooks/useLogLive";
import { formatMessageTime } from "../../../app/javascript/react/lib/utils/dateFormatting";
import type {
  Channel,
  Message as MessageType,
} from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: () => null,
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => null,
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { delete: jest.fn() },
}));

const conversation = (
  kind: Channel["kind"],
  name: string,
  memberNames: string[] = []
) =>
  ({
    kind,
    name,
    members: memberNames.map((n, i) => ({ id: i + 1, name: n })),
  }) as Pick<Channel, "kind" | "name" | "members">;

const message = (
  id: number,
  overrides: Partial<MessageType> = {}
): MessageType => ({
  id,
  content: `<p>Message ${id}</p>`,
  user_id: 1,
  channel_id: 3,
  created_at: "2026-10-22T10:32:00Z",
  updated_at: "2026-10-22T10:32:00Z",
  user: {
    id: 1,
    name: "Ana",
    email: "ana@example.com",
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
  },
  ...overrides,
});

describe("message log names", () => {
  it("names a channel's log after the channel, like its composer", () => {
    const general = conversation("public_channel", "General");

    expect(messageListLabel(general)).toBe("Messages in #General");
    expect(composerLabel(general)).toBe("Message #General");
  });

  it("names a DM's log after the people in it", () => {
    expect(messageListLabel(conversation("direct_message", "", ["Alice"]))).toBe(
      "Messages with Alice"
    );
    expect(
      messageListLabel(conversation("direct_message", "", ["Alice", "Bob"]))
    ).toBe("Messages with Alice and Bob");
    expect(dmMessageListLabel([])).toBe("Messages");
  });

  it("names the thread panel's log Thread", () => {
    expect(THREAD_LIST_LABEL).toBe("Thread");
  });
});

describe("message log markup", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) =>
    act(() => {
      root.render(element);
    });

  const articleNames = () =>
    Array.from(container.querySelectorAll("article")).map((el) =>
      el.getAttribute("aria-label")
    );

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("makes each message an article named by its author and time", () => {
    const time = formatMessageTime("2026-10-22T10:32:00Z");
    render(<Message message={message(1)} />);

    const article = container.querySelector("article")!;
    expect(article.getAttribute("aria-label")).toBe(`Ana, ${time}`);
    expect(article.getAttribute("data-message-id")).toBe("1");
  });

  it("names messages from deleted users and deleted messages too", () => {
    const time = formatMessageTime("2026-10-22T10:32:00Z");
    render(
      <>
        <Message message={message(1, { user: undefined })} />
        <Message message={message(2, { deleted: true, content: "" })} />
      </>
    );

    expect(articleNames()).toEqual([`Unknown User, ${time}`, `Ana, ${time}`]);
    expect(container.textContent).toContain("This message was deleted");
  });

  const thread = (root: MessageType, replies: MessageType[]) => (
    <ThreadRepliesList
      rootMessage={root}
      replies={replies}
      channelId={3}
      organizationId={1}
      repliesContainerRef={createRef<HTMLDivElement>()}
      onImageClick={jest.fn()}
      onEdit={jest.fn()}
      deleteReply={jest.fn()}
    />
  );

  it("makes the thread panel's replies a log named Thread", () => {
    render(thread(message(1), [message(2), message(3)]));

    const log = container.querySelector('[role="log"]')!;
    expect(log.getAttribute("aria-label")).toBe("Thread");
    expect(log.getAttribute("aria-live")).toBe("polite");
    expect(log.querySelectorAll("article")).toHaveLength(3);
  });

  it("does not read out another thread opened into the panel", async () => {
    render(thread(message(1), [message(2)]));
    render(thread(message(10), [message(11), message(12)]));

    const log = container.querySelector('[role="log"]')!;
    expect(log.getAttribute("aria-live")).toBe("off");

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, LOG_QUIET_MS + 50));
    });

    expect(log.getAttribute("aria-live")).toBe("polite");
  });

  it("keeps the thread log quiet while older replies load", () => {
    render(
      <ThreadRepliesList
        rootMessage={message(1)}
        replies={[message(2)]}
        channelId={3}
        organizationId={1}
        repliesContainerRef={createRef<HTMLDivElement>()}
        onImageClick={jest.fn()}
        onEdit={jest.fn()}
        deleteReply={jest.fn()}
        onLoadOlder={jest.fn()}
        loadingOlder
      />
    );

    expect(
      container.querySelector('[role="log"]')!.getAttribute("aria-live")
    ).toBe("off");
  });
});
