/**
 * A message from someone else arriving while the channel is scrolled up to
 * older messages leaves the list where it is and shows a "New messages" pill
 * above the composer; the pill takes you to the newest message and goes once
 * you are back near the bottom. Near the bottom, or for your own message,
 * the list follows the new message as before (PCORE-646).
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

let mockNotify: (data: Record<string, unknown>) => void = () => {};
const mockMarkAsRead = jest.fn();
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ markAsRead: mockMarkAsRead }),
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

const mockScrollDelayed = jest.fn();
jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: mockScrollDelayed }),
}));

jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: false }),
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id}>{message.content}</div>
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = messagesService.index as jest.Mock;
const after = messagesService.after as jest.Mock;

const OTHER_USER = 2;
const message = (id: number, userId = OTHER_USER) =>
  ({ id, user_id: userId, channel_id: 1, content: `Message ${id}` }) as Message;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("MessageList new messages pill", () => {
  let container: HTMLDivElement;
  let root: Root;

  const list = () => container.querySelector<HTMLElement>("#messages")!;
  const pill = () =>
    container.querySelector<HTMLButtonElement>("button[data-new-messages-pill]");
  const ids = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]")).map(
      (el) => Number(el.dataset.messageId)
    );

  // jsdom lays nothing out: a list 2000 px tall in a 500 px view
  const scrollTo = (top: number) =>
    act(() => {
      Object.defineProperty(list(), "scrollHeight", { configurable: true, value: 2000 });
      Object.defineProperty(list(), "clientHeight", { configurable: true, value: 500 });
      list().scrollTop = top;
      list().dispatchEvent(new Event("scroll"));
    });
  const scrollUp = () => scrollTo(0);
  // Within 120 px of the end
  const scrollNearBottom = () => scrollTo(1400);

  const arrive = (msg: Message) =>
    act(() => mockNotify({ type: "new_message", channel_id: 1, message: msg }));

  beforeEach(async () => {
    index.mockReset().mockResolvedValue({
      success: true,
      messages: [message(1), message(2), message(3)],
      has_more: false,
      oldest_id: 1,
    });
    after.mockReset();
    mockMarkAsRead.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <MessageList channelId={1} currentUserId={1} ariaLabel="Messages in #General" />
      );
    });
    await flush();
    mockScrollDelayed.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("stays put and shows the pill for someone else's message while scrolled up", async () => {
    scrollUp();
    arrive(message(4));
    await flush();

    expect(ids()).toEqual([1, 2, 3, 4]);
    expect(pill()?.textContent).toBe("New messages ↓");
    expect(mockScrollDelayed).not.toHaveBeenCalled();
    // The open channel is read, as before
    expect(mockMarkAsRead).toHaveBeenCalledWith(1);
  });

  it("follows the new message with no pill near the bottom", async () => {
    scrollNearBottom();
    arrive(message(4));
    await flush();

    expect(ids()).toEqual([1, 2, 3, 4]);
    expect(pill()).toBeNull();
    expect(mockScrollDelayed).toHaveBeenCalled();
  });

  it("scrolls to your own message with no pill, however far up you are", async () => {
    scrollUp();
    arrive(message(4, 1));
    await flush();

    expect(pill()).toBeNull();
    expect(mockScrollDelayed).toHaveBeenCalled();
  });

  it("jumps smoothly to the newest message on click and goes", async () => {
    scrollUp();
    arrive(message(4));
    await flush();
    const scrollToSpy = jest.fn();
    list().scrollTo = scrollToSpy as unknown as typeof Element.prototype.scrollTo;

    act(() => pill()!.click());

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 2000, behavior: "smooth" });
    expect(pill()).toBeNull();
  });

  it("goes once you scroll back near the bottom yourself", async () => {
    scrollUp();
    arrive(message(4));
    await flush();
    expect(pill()).not.toBeNull();

    scrollTo(600);
    expect(pill()).not.toBeNull();
    scrollNearBottom();
    expect(pill()).toBeNull();
  });

  it("shows for messages caught up after a reconnect while scrolled up", async () => {
    after.mockResolvedValue({ success: true, messages: [message(4), message(5)], has_more: false });
    scrollUp();
    act(() => mockNotify({ type: "reconnected" }));
    await flush();

    expect(ids()).toEqual([1, 2, 3, 4, 5]);
    expect(pill()).not.toBeNull();
    expect(mockScrollDelayed).not.toHaveBeenCalled();
  });
});
