/**
 * When the on-screen keyboard opens, the viewport and with it the message
 * list get shorter. A list that was at the bottom stays there, so the
 * newest message doesn't slide under the composer; one scrolled up into
 * the history keeps its place.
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
    useBrowserNotifications: () => ({ handleBrowserNotification: () => {} }),
    useNotificationHandlers: () => ({ handleNotification: () => {} }),
  };
});

jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: () => {} }),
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

// jsdom has no layout or ResizeObserver: the list's heights are set by
// hand and resize() runs the observers like a layout change would
const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
class FakeResizeObserver {
  private entry: { callback: ResizeObserverCallback; targets: Element[] };
  constructor(callback: ResizeObserverCallback) {
    this.entry = { callback, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.targets.push(target);
  }
  unobserve() {}
  disconnect() {
    observers.splice(observers.indexOf(this.entry), 1);
  }
}

const SCROLL_HEIGHT = 2000;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("MessageList with the keyboard opening", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalResizeObserver: typeof ResizeObserver | undefined;

  const list = () => container.querySelector<HTMLElement>("#messages")!;

  const setClientHeight = (el: HTMLElement, height: number) =>
    Object.defineProperty(el, "clientHeight", {
      configurable: true,
      value: height,
    });

  const scrollTo = (el: HTMLElement, top: number) => {
    el.scrollTop = top;
    el.dispatchEvent(new Event("scroll"));
  };

  const resize = (el: HTMLElement, height: number) => {
    setClientHeight(el, height);
    act(() => {
      observers
        .filter((o) => o.targets.includes(el))
        .forEach((o) => o.callback([], o as unknown as ResizeObserver));
    });
  };

  const renderList = async () => {
    act(() => {
      root.render(
        <MessageList
          channelId={1}
          currentUserId={1}
          ariaLabel="Messages in #General"
        />
      );
    });
    await flush();
  };

  beforeAll(() => {
    // jsdom clamps nothing and reports 0 for scrollHeight
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get: () => SCROLL_HEIGHT,
    });
  });

  afterAll(() => {
    delete (HTMLElement.prototype as unknown as { scrollHeight?: number })
      .scrollHeight;
  });

  beforeEach(() => {
    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver =
      FakeResizeObserver as unknown as typeof ResizeObserver;
    (messagesService.index as jest.Mock).mockReset().mockResolvedValue({
      success: true,
      messages: Array.from({ length: 20 }, (_, i) => ({ id: i + 1 }) as Message),
      has_more: false,
      oldest_id: 1,
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    globalThis.ResizeObserver = originalResizeObserver!;
  });

  it("keeps the newest message in view when the list gets shorter at the bottom", async () => {
    await renderList();
    const el = list();
    resize(el, 800);
    scrollTo(el, SCROLL_HEIGHT - 800);

    resize(el, 450);

    expect(el.scrollTop).toBe(SCROLL_HEIGHT);
  });

  it("counts a list within a few pixels of the end as at the bottom", async () => {
    await renderList();
    const el = list();
    resize(el, 800);
    scrollTo(el, SCROLL_HEIGHT - 800 - 5);

    resize(el, 450);

    expect(el.scrollTop).toBe(SCROLL_HEIGHT);
  });

  it("leaves a list scrolled up into the history where it was", async () => {
    await renderList();
    const el = list();
    resize(el, 800);
    scrollTo(el, 300);

    resize(el, 450);

    expect(el.scrollTop).toBe(300);
  });

  it("does not move the list when it gets taller", async () => {
    await renderList();
    const el = list();
    resize(el, 450);
    scrollTo(el, 300);

    resize(el, 800);

    expect(el.scrollTop).toBe(300);
  });

  it("stops observing once the list is unmounted", async () => {
    await renderList();
    expect(observers).toHaveLength(1);

    act(() => root.unmount());
    root = createRoot(container);

    expect(observers).toHaveLength(0);
  });
});
