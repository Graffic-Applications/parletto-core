/**
 * Tests for ThreadPanel with a deleted root (PCORE-138): the "Reply in thread"
 * composer is replaced by a note, also when the root is deleted while the
 * panel is open, and the existing replies are still listed.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { ThreadPanel } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanel";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { Message } from "../../../app/javascript/react/types";

let notificationHandler: ((data: NotificationData) => void) | null = null;

jest.mock("react-router-dom", () => ({
  useNavigate: () => jest.fn(),
  useParams: () => ({}),
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { markRead: jest.fn(() => Promise.resolve()) },
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    notificationHandler = handler;
  },
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react");
  return {
    useMessages: ({ initialMessages }: { initialMessages: unknown[] }) => {
      const [messages, setMessages] = React.useState(initialMessages);
      return {
        messages,
        setMessages,
        editingMessage: null,
        setEditingMessage: jest.fn(),
        deleteMessage: jest.fn(),
        updateMessage: jest.fn(),
      };
    },
    useNotificationHandlers: () => ({
      handleReactionUpdate: jest.fn(),
      handleLinkPreview: jest.fn(),
    }),
  };
});

jest.mock("../../../app/javascript/react/lib/hooks/useThreadPanelResize", () => ({
  useThreadPanelResize: () => ({ panelWidth: 400 }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useThreadPanelUrl", () => ({
  useThreadPanelUrl: jest.fn(),
}));

jest.mock("../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanelHeader", () => ({
  ThreadPanelHeader: () => null,
}));

jest.mock("../../../app/javascript/react/components/messages/ThreadPanel/ThreadRepliesList", () => ({
  ThreadRepliesList: ({ replies }: { replies: { id: number }[] }) => (
    <ul>
      {replies.map((r) => (
        <li key={r.id} data-testid={`reply-${r.id}`} />
      ))}
    </ul>
  ),
}));

jest.mock("../../../app/javascript/react/components/messages/ThreadPanel/ThreadReplyForm", () => ({
  ThreadReplyForm: () => <form data-testid="thread-reply-form" />,
}));

jest.mock("../../../app/javascript/react/components/dialogs/ImageDialog", () => ({
  ImageDialog: () => null,
}));

jest.mock("../../../app/javascript/react/components/dialogs/MessageEditDialog", () => ({
  MessageEditDialog: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const reply = { id: 2, channel_id: 5, thread_root_id: 1 } as Message;

describe("ThreadPanel with a deleted root", () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderPanel = (rootMessage: Message) => {
    act(() => {
      root.render(
        <ThreadPanel
          channelId={5}
          rootMessage={rootMessage}
          replies={[reply]}
          organizationId={1}
          onClose={jest.fn()}
        />
      );
    });
  };

  const form = () => container.querySelector('[data-testid="thread-reply-form"]');
  const note = () => container.querySelector('[data-testid="thread-closed-note"]');

  beforeEach(() => {
    notificationHandler = null;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the composer for a live root", () => {
    renderPanel({ id: 1, channel_id: 5 } as Message);

    expect(form()).not.toBeNull();
    expect(note()).toBeNull();
  });

  it("replaces the composer with a note and keeps the replies for a deleted root", () => {
    renderPanel({ id: 1, channel_id: 5, deleted: true } as Message);

    expect(form()).toBeNull();
    expect(note()?.textContent).toContain("closed to new replies");
    expect(container.querySelector('[data-testid="reply-2"]')).not.toBeNull();
  });

  it("closes the composer when the root is deleted while the panel is open", () => {
    renderPanel({ id: 1, channel_id: 5 } as Message);

    // A deleted reply doesn't close the thread
    act(() => notificationHandler!({ type: "message_delete", channel_id: 5, message_id: 2 }));
    expect(form()).not.toBeNull();

    act(() => notificationHandler!({ type: "message_delete", channel_id: 5, message_id: 1 }));
    expect(form()).toBeNull();
    expect(note()).not.toBeNull();
    expect(container.querySelector('[data-testid="reply-2"]')).not.toBeNull();
  });
});

describe("ThreadPanel in an archived channel (PCORE-380)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("replaces the composer with the channel's note and keeps the replies", () => {
    act(() => {
      root.render(
        <ThreadPanel
          channelId={5}
          rootMessage={{ id: 1, channel_id: 5 } as Message}
          replies={[reply]}
          organizationId={1}
          repliesClosedNote="This channel is archived, so the thread takes no new replies."
          onClose={jest.fn()}
        />
      );
    });

    expect(container.querySelector('[data-testid="thread-reply-form"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="thread-closed-note"]')?.textContent
    ).toBe("This channel is archived, so the thread takes no new replies.");
    expect(container.querySelector('[data-testid="reply-2"]')).not.toBeNull();
  });
});
