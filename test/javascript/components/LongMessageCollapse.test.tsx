/**
 * A very long message folds to its first lines with "Show more", as in
 * Slack (PCORE-915); "Show less" folds it back. jsdom has no layout, so a
 * message's height here is 24 px per line (<div>) of its text.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { highlightMessage } from "../../../app/javascript/react/lib/utils/messageLinks";
import type { Message as MessageType } from "../../../app/javascript/react/types";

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

const LINE_PX = 24;

const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `<div>Line ${i + 1}</div>`).join("");

const message = (content: string, extra: Partial<MessageType> = {}): MessageType => ({
  id: 7,
  content,
  user_id: 1,
  channel_id: 3,
  created_at: "2026-10-22T10:00:00Z",
  updated_at: "2026-10-22T10:00:00Z",
  user: {
    id: 1,
    name: "Ana",
    email: "ana@example.com",
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
  },
  ...extra,
});

// The ResizeObservers the messages set up, to play a resize
let observers: { callback: () => void; elements: Element[] }[] = [];

class FakeResizeObserver {
  entry: { callback: () => void; elements: Element[] };
  constructor(callback: () => void) {
    this.entry = { callback, elements: [] };
    observers.push(this.entry);
  }
  observe(element: Element) {
    this.entry.elements.push(element);
  }
  disconnect() {
    observers = observers.filter((o) => o !== this.entry);
  }
  unobserve() {}
}

describe("long message Show more / Show less", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalScrollHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "scrollHeight"
  );

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };

  const content = () => container.querySelector<HTMLElement>(".prose")!;
  const toggle = () =>
    container.querySelector<HTMLButtonElement>("[data-long-text-toggle]");
  const resize = () =>
    act(() => {
      observers.forEach((o) => o.callback());
    });

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.querySelectorAll("div").length * LINE_PX;
      },
    });
  });

  afterAll(() => {
    if (originalScrollHeight) {
      Object.defineProperty(HTMLElement.prototype, "scrollHeight", originalScrollHeight);
    }
  });

  beforeEach(() => {
    observers = [];
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver =
      FakeResizeObserver;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.documentElement.style.fontSize = "";
    delete (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
  });

  it("folds a 60-line message with Show more", () => {
    render(<Message message={message(lines(60))} />);

    expect(content().dataset.longText).toBe("collapsed");
    expect(toggle()!.textContent).toBe("Show more");
    expect(toggle()!.getAttribute("aria-expanded")).toBe("false");
    // All of the text is there, under the clamp
    expect(content().textContent).toContain("Line 60");
  });

  it("leaves a short message alone", () => {
    render(<Message message={message(lines(3))} />);

    expect(content().dataset.longText).toBeUndefined();
    expect(toggle()).toBeNull();
  });

  it("opens with Show more and folds again with Show less", () => {
    const onViewThread = jest.fn();
    render(<Message message={message(lines(60))} onViewThread={onViewThread} />);

    act(() => toggle()!.click());
    expect(content().dataset.longText).toBe("expanded");
    expect(toggle()!.textContent).toBe("Show less");
    expect(toggle()!.getAttribute("aria-expanded")).toBe("true");

    act(() => toggle()!.click());
    expect(content().dataset.longText).toBe("collapsed");
    expect(toggle()!.textContent).toBe("Show more");
    expect(onViewThread).not.toHaveBeenCalled();
  });

  it("stays open through a live edit", () => {
    render(<Message message={message(lines(60))} />);
    act(() => toggle()!.click());

    render(<Message message={message(lines(61), { edited: true })} />);
    expect(content().dataset.longText).toBe("expanded");
    expect(toggle()!.textContent).toBe("Show less");
  });

  it("measures again when the text size changes", () => {
    // 21 lines: 504 px, over the limit of 30rem at 16 px, under it at 20 px
    render(<Message message={message(lines(21))} />);
    expect(toggle()).not.toBeNull();

    document.documentElement.style.fontSize = "20px";
    resize();
    expect(toggle()).toBeNull();
    expect(content().dataset.longText).toBeUndefined();

    document.documentElement.style.fontSize = "16px";
    resize();
    expect(content().dataset.longText).toBe("collapsed");
  });

  it("shows a message link's target in full", () => {
    jest.useFakeTimers();
    try {
      render(<Message message={message(lines(60))} />);
      act(() => {
        highlightMessage(7, () => container);
      });
      expect(content().dataset.longText).toBe("expanded");
      expect(toggle()!.textContent).toBe("Show less");
    } finally {
      jest.runOnlyPendingTimers();
      jest.useRealTimers();
    }
  });

  it("drops the button when the message is deleted", () => {
    render(<Message message={message(lines(60))} />);
    render(<Message message={message(lines(60), { deleted: true })} />);

    expect(toggle()).toBeNull();
  });
});
