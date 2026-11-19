/**
 * After the cable reconnects (the app was in the background, the network
 * dropped), the open channel fetches the messages posted meanwhile
 * (after_id its newest), or the newest page when more than a page was missed.
 * With the synced_at of its read, the same request brings the loaded
 * messages edited or deleted meanwhile (changed), which replace them.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageList } from "../../../app/javascript/react/components/messages/MessageList";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    index: jest.fn(),
    around: jest.fn(),
    after: jest.fn(),
    thread: jest.fn(),
  },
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

let mockNotify: (data: { type: string }) => void = () => {};
const mockMarkAsRead = jest.fn();
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ markAsRead: mockMarkAsRead }),
  useNotificationSubscription: (handler: (data: { type: string }) => void) => {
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

const mockScrollDelayed = jest.fn();
jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: mockScrollDelayed }),
}));

// The older-messages sentinel never comes into view here
jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: false }),
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id}>
      {message.deleted ? "deleted" : message.content}
    </div>
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = messagesService.index as jest.Mock;
const after = messagesService.after as jest.Mock;

const page = (ids: number[]) => ids.map((id) => ({ id }) as Message);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });


describe("MessageList after a reconnect", () => {
  let container: HTMLDivElement;
  let root: Root;

  const ids = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]")).map(
      (el) => Number(el.dataset.messageId)
    );

  const reconnect = async () => {
    act(() => mockNotify({ type: "reconnected" }));
    await flush();
  };

  beforeEach(async () => {
    index.mockReset().mockResolvedValue({
      success: true,
      messages: page(range(41, 60)),
      has_more: true,
      oldest_id: 41,
    });
    after.mockReset();
    mockMarkAsRead.mockReset();
    mockScrollDelayed.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <MessageList channelId={1} currentUserId={1} ariaLabel="Messages in #General" />
      );
    });
    await flush();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("appends the messages posted while the cable was down", async () => {
    after.mockResolvedValue({
      success: true,
      messages: page([61, 62]),
      has_more: false,
    });

    await reconnect();

    // No synced_at in that read: new messages only
    expect(after).toHaveBeenCalledWith(1, 60, undefined);
    expect(ids()).toEqual(range(41, 62));
    expect(mockMarkAsRead).toHaveBeenCalledWith(1);
  });

  it("leaves the list alone when nothing was missed", async () => {
    after.mockResolvedValue({ success: true, messages: [], has_more: false });

    await reconnect();

    expect(ids()).toEqual(range(41, 60));
    expect(mockMarkAsRead).not.toHaveBeenCalled();
  });

  it("loads the newest page when more than a page was missed", async () => {
    after.mockResolvedValue({
      success: true,
      messages: page(range(61, 110)),
      has_more: true,
    });
    index.mockResolvedValue({
      success: true,
      messages: page(range(131, 150)),
      has_more: true,
      oldest_id: 131,
    });

    await reconnect();

    expect(index).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(range(131, 150));
  });

  // The first connect: what was broadcast between the history read and the
  // subscription reached no one (PCORE-512)
  describe("on the first subscription", () => {
    let resolveIndex: (value: unknown) => void;

    const notify = (data: Record<string, unknown>) => act(() => mockNotify(data as { type: string }));

    beforeEach(async () => {
      act(() => root.unmount());
      index.mockReset().mockReturnValue(
        new Promise((resolve) => {
          resolveIndex = resolve;
        })
      );
      after.mockResolvedValue({ success: true, messages: page([61]), has_more: false });
      root = createRoot(container);
      act(() => {
        root.render(
          <MessageList channelId={1} currentUserId={1} ariaLabel="Messages in #General" />
        );
      });
      await flush();
      expect(index).toHaveBeenCalledTimes(1);
    });

    const loadHistory = async () => {
      resolveIndex({ success: true, messages: page(range(41, 60)), has_more: true, oldest_id: 41 });
      await flush();
    };

    it("catches up when it comes after the history loaded", async () => {
      await loadHistory();
      expect(after).not.toHaveBeenCalled();

      notify({ type: "connected" });
      await flush();

      expect(after).toHaveBeenCalledWith(1, 60, undefined);
      expect(ids()).toEqual(range(41, 61));
    });

    it("catches up once the history loads when it came while the request was out", async () => {
      notify({ type: "connected" });
      await flush();
      expect(after).not.toHaveBeenCalled();

      await loadHistory();

      expect(after).toHaveBeenCalledTimes(1);
      expect(after).toHaveBeenCalledWith(1, 60, undefined);
      expect(ids()).toEqual(range(41, 61));
    });

    it("keeps a message broadcast while the request was out", async () => {
      notify({ type: "new_message", channel_id: 1, message: { id: 61, channel_id: 1 } });
      await loadHistory();

      expect(ids()).toEqual(range(41, 61));
    });

    it("costs no request when it came before the request went out", async () => {
      act(() => root.unmount());
      index.mockReset().mockResolvedValue({
        success: true,
        messages: page(range(41, 60)),
        has_more: true,
        oldest_id: 41,
      });
      root = createRoot(container);
      act(() => {
        root.render(
          <MessageList channelId={1} currentUserId={1} ariaLabel="Messages in #General" />
        );
        // Before issueAssetCookie resolves, so before the index request
        mockNotify({ type: "connected" });
      });
      await flush();

      expect(ids()).toEqual(range(41, 60));
      expect(after).not.toHaveBeenCalled();
    });
  });

  describe("with the read's synced_at", () => {
    const syncedAt = "2026-11-16T15:00:00.000000Z";

    const texts = () =>
      Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]")).map(
        (el) => el.textContent
      );

    beforeEach(async () => {
      act(() => root.unmount());
      index.mockReset().mockResolvedValue({
        success: true,
        messages: range(41, 45).map((id) => ({ id, content: `m${id}` }) as Message),
        has_more: true,
        oldest_id: 41,
        synced_at: syncedAt,
      });
      root = createRoot(container);
      act(() => {
        root.render(
          <MessageList channelId={1} currentUserId={1} ariaLabel="Messages in #General" />
        );
      });
      await flush();
      mockScrollDelayed.mockReset();
    });

    it("asks for the loaded messages changed since, and applies edits and deletes", async () => {
      after.mockResolvedValue({
        success: true,
        messages: [{ id: 46, content: "m46" } as Message],
        has_more: false,
        synced_at: "2026-11-16T15:05:00.000000Z",
        changed: [
          { id: 42, content: "m42 edited", edited: true } as Message,
          { id: 44, content: "", deleted: true } as Message,
        ],
        changed_has_more: false,
      });

      await reconnect();

      expect(after).toHaveBeenCalledWith(1, 45, {
        changedSince: syncedAt,
        changedFromId: 41,
      });
      expect(texts()).toEqual(["m41", "m42 edited", "m43", "deleted", "m45", "m46"]);
      expect(mockMarkAsRead).toHaveBeenCalledWith(1);

      // The next catch-up starts from this one's synced_at
      after.mockResolvedValue({ success: true, messages: [], has_more: false, changed: [] });
      await reconnect();
      expect(after).toHaveBeenLastCalledWith(1, 46, {
        changedSince: "2026-11-16T15:05:00.000000Z",
        changedFromId: 41,
      });
    });

    it("an edit alone doesn't mark the channel read or scroll", async () => {
      after.mockResolvedValue({
        success: true,
        messages: [],
        has_more: false,
        changed: [{ id: 43, content: "m43 edited" } as Message],
      });

      await reconnect();

      expect(texts()).toEqual(["m41", "m42", "m43 edited", "m44", "m45"]);
      expect(mockMarkAsRead).not.toHaveBeenCalled();
      expect(mockScrollDelayed).not.toHaveBeenCalled();
    });

    it("loads the newest page when more than a page changed", async () => {
      after.mockResolvedValue({
        success: true,
        messages: [],
        has_more: false,
        changed: page(range(41, 45)),
        changed_has_more: true,
      });

      await reconnect();

      expect(index).toHaveBeenCalledTimes(2);
    });
  });
});
