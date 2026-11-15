/**
 * After the cable reconnects (the app was in the background, the network
 * dropped), the open channel fetches the messages posted meanwhile
 * (after_id its newest), or the newest page when more than a page was missed.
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
    useBrowserNotifications: () => ({ handleBrowserNotification: () => {} }),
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
    <div data-message-id={message.id} />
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

    expect(after).toHaveBeenCalledWith(1, 60);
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
});
