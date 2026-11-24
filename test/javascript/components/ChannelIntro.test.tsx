/**
 * The start of a channel (PCORE-529): who created it and when, its topic,
 * and Add people / Add description buttons. General explains what it is
 * for and has no Add people. The message list shows it when the channel is
 * empty and above the oldest message once the whole history is loaded.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { ChannelIntro } from "../../../app/javascript/react/components/messages/ChannelIntro";
import { MessageList } from "../../../app/javascript/react/components/messages/MessageList";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type {
  ChannelWithMembership,
  Message,
} from "../../../app/javascript/react/types";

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
    useNotificationHandlers: () => ({ handleNotification: () => {} }),
  };
});

jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: jest.fn() }),
}));

jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: false }),
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id} />
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = messagesService.index as jest.Mock;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const channel = (
  overrides: Partial<ChannelWithMembership> = {}
): ChannelWithMembership => ({
  id: 7,
  name: "marketing",
  description: null,
  kind: "public_channel",
  organization_id: 1,
  archived: false,
  deleted: false,
  created_at: "2026-11-12T10:00:00Z",
  updated_at: "2026-11-12T10:00:00Z",
  created_by: { id: 3, name: "Ada" },
  general: false,
  ...overrides,
});

describe("ChannelIntro", () => {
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

  const render = (node: React.ReactNode) => act(() => root.render(node));
  const button = (label: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === label
    );
  const intro = () => container.querySelector('[data-testid="channel-intro"]');

  it("says where the channel starts, who created it and when, and fires its actions", () => {
    const onAddPeople = jest.fn();
    const onEditDescription = jest.fn();
    render(
      <ChannelIntro
        channel={channel()}
        onAddPeople={onAddPeople}
        onEditDescription={onEditDescription}
      />
    );

    expect(container.textContent).toContain(
      "This is the very beginning of the #marketing channel"
    );
    expect(container.textContent).toContain(
      "Created by Ada on 12 November 2026"
    );
    expect(
      container.querySelector('[data-testid="channel-intro-description"]')
    ).toBeNull();
    expect(button("Edit description")).toBeUndefined();

    act(() => button("Add people")!.click());
    act(() => button("Add description")!.click());
    expect(onAddPeople).toHaveBeenCalledTimes(1);
    expect(onEditDescription).toHaveBeenCalledTimes(1);
  });

  it("shows the topic with Edit description, and no creator when none is recorded", () => {
    render(
      <ChannelIntro
        channel={channel({
          description: "Campaigns and launches",
          created_by: null,
        })}
        onEditDescription={() => {}}
      />
    );

    expect(
      container.querySelector('[data-testid="channel-intro-description"]')
        ?.textContent
    ).toBe("Campaigns and launches");
    expect(container.textContent).toContain("Created on 12 November 2026");
    expect(container.textContent).not.toContain("Created by");
    expect(button("Edit description")).toBeDefined();
    expect(button("Add description")).toBeUndefined();
    // Not allowed to add people: no button
    expect(button("Add people")).toBeUndefined();
  });

  it("explains General and offers no Add people, since everyone is in it", () => {
    render(
      <ChannelIntro
        channel={channel({ name: "General", general: true })}
        onAddPeople={() => {}}
        onEditDescription={() => {}}
      />
    );

    expect(container.textContent).toContain(
      "This is the one channel that will always include everyone. It's a great spot for announcements and team-wide conversations."
    );
    expect(button("Add people")).toBeUndefined();
    expect(button("Add description")).toBeDefined();
  });

  it("uses a lock and no # for a private channel", () => {
    render(<ChannelIntro channel={channel({ kind: "private_channel" })} />);

    expect(container.textContent).toContain(
      "This is the very beginning of the marketing channel"
    );
    expect(container.querySelector("svg.lucide-lock")).not.toBeNull();
    expect(container.querySelector("svg.lucide-hash")).toBeNull();
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  describe("in the message list", () => {
    const renderList = (withIntro = true) =>
      render(
        <MessageList
          channelId={7}
          currentUserId={1}
          ariaLabel="Messages in #marketing"
          intro={withIntro ? <ChannelIntro channel={channel()} /> : undefined}
        />
      );

    beforeEach(() => index.mockReset());

    it("replaces the empty text in an empty channel", async () => {
      index.mockResolvedValue({ success: true, messages: [], has_more: false });
      renderList();
      await flush();

      expect(intro()).not.toBeNull();
      expect(container.textContent).not.toContain("No messages yet");
    });

    it("keeps the empty text without an intro (DMs)", async () => {
      index.mockResolvedValue({ success: true, messages: [], has_more: false });
      renderList(false);
      await flush();

      expect(intro()).toBeNull();
      expect(container.textContent).toContain(
        "No messages yet. Start the conversation!"
      );
    });

    it("sits above the oldest message once the whole history is loaded", async () => {
      index.mockResolvedValue({
        success: true,
        messages: [{ id: 1 }, { id: 2 }] as Message[],
        has_more: false,
        oldest_id: 1,
      });
      renderList();
      await flush();

      const first = container.querySelector('[data-message-id="1"]')!;
      expect(intro()).not.toBeNull();
      expect(
        intro()!.compareDocumentPosition(first) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("is left out while older history is still to load", async () => {
      index.mockResolvedValue({
        success: true,
        messages: [{ id: 21 }, { id: 22 }] as Message[],
        has_more: true,
        oldest_id: 21,
      });
      renderList();
      await flush();

      expect(container.querySelector('[data-message-id="21"]')).not.toBeNull();
      expect(intro()).toBeNull();
    });
  });
});
