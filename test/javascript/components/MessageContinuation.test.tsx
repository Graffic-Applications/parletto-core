/**
 * A message grouped under the previous one from the same person
 * (PCORE-606) has no avatar or name; its time is in the gutter, and its
 * hover actions, reactions and thread link still work.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";
import { setTimeFormatPreference } from "../../../app/javascript/react/lib/utils/timeFormat";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/contexts/BlockedUsersContext", () => ({
  useBlockedUsers: () => ({ isBlocked: (id: number | null | undefined) => id === 9 }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: ({ placement }: { placement?: string }) => (
    <span role="toolbar" aria-label="Message actions" data-placement={placement} />
  ),
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => null,
}));

// Local times with the clock pinned to the same day, so "today at 3:07 PM"
// holds in any timezone and at any hour the suite runs
const NOW = new Date(2026, 11, 13, 18, 0);
const createdAt = new Date(2026, 11, 13, 15, 7).toISOString();
const message = (extra: Partial<MessageType> = {}): MessageType =>
  ({
    id: 12,
    kind: "message",
    content: "<div>Second thought</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: createdAt,
    updated_at: createdAt,
    user: { id: 2, name: "Bea", photo_url: "/bea.png" },
    reactions: [],
    ...extra,
  }) as unknown as MessageType;

describe("a continuation message", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };
  const article = () => container.querySelector("article")!;

  beforeEach(() => {
    // Only Date is faked; React and the effects keep real timers
    jest.useFakeTimers({
      now: NOW,
      doNotFake: [
        "hrtime",
        "nextTick",
        "performance",
        "queueMicrotask",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "requestIdleCallback",
        "cancelIdleCallback",
        "setImmediate",
        "clearImmediate",
        "setInterval",
        "clearInterval",
        "setTimeout",
        "clearTimeout",
      ],
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  it("shows the avatar, name and time on the first message of a group", () => {
    render(<Message message={message()} hasContinuation />);

    expect(container.querySelector("strong")?.textContent).toBe("Bea");
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.querySelector("[data-gutter-time]")).toBeNull();
    expect(
      container.querySelector("[role=toolbar]")?.getAttribute("data-placement")
    ).toBe("after-time");
    // Tight below, so the next message sits close
    expect(article().className).toContain("pb-1");
    expect(article().className).toContain("pt-4");
  });

  // PCORE-604: a photo that fails to load shows the initial, on the
  // message that carries the group's avatar too
  it("falls back to the initial when the first message's photo fails", () => {
    render(<Message message={message()} hasContinuation />);

    act(() => {
      container.querySelector("img")!.dispatchEvent(new Event("error"));
    });

    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("B");
    expect(container.querySelector("strong")?.textContent).toBe("Bea");
  });

  it("has no avatar or name, and the time in the gutter", () => {
    render(<Message message={message({ edited: true })} isContinuation />);

    expect(container.querySelector("strong")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("Second thought");
    expect(container.textContent).toContain("(edited)");
    const gutter = container.querySelector("[data-gutter-time]")!;
    expect(gutter.textContent).toBe("3:07");
    expect(gutter.className).toContain("opacity-0");
    expect(gutter.className).toContain("group-hover:opacity-100");
    // Still named for screen readers
    expect(article().getAttribute("aria-label")).toBe("Bea, today at 3:07 PM");
    expect(article().className).toContain("pt-1");
  });

  // PCORE-724: the 12/24-hour setting applies to rendered messages at once
  it("follows the time format setting in the gutter and the full time", () => {
    try {
      render(<Message message={message()} isContinuation />);
      const gutter = () => container.querySelector("[data-gutter-time]")!;
      expect(gutter().textContent).toBe("3:07");

      act(() => setTimeFormatPreference("24h"));
      expect(gutter().textContent).toBe("15:07");
      expect(gutter().getAttribute("title")).toBe(
        "Sunday, December 13, 2026 at 15:07"
      );
      expect(article().getAttribute("aria-label")).toBe("Bea, today at 15:07");

      act(() => setTimeFormatPreference("12h"));
      expect(gutter().textContent).toBe("3:07");
      expect(article().getAttribute("aria-label")).toBe("Bea, today at 3:07 PM");
    } finally {
      setTimeFormatPreference(null);
    }
  });

  it("keeps its hover actions, reactions and thread link", () => {
    const onReact = jest.fn();
    const onViewThread = jest.fn();
    render(
      <Message
        message={message({
          reply_count: 2,
          reactions: [{ emoji: "👍", users: [{ id: 1, name: "Al" }] }],
        } as Partial<MessageType>)}
        isContinuation
        onReact={onReact}
        onViewThread={onViewThread}
      />
    );

    expect(
      container.querySelector("[role=toolbar]")?.getAttribute("data-placement")
    ).toBe("corner");

    act(() => {
      container.querySelector<HTMLButtonElement>("button[title='Al']")!.click();
    });
    expect(onReact).toHaveBeenCalledWith(12, "👍");

    act(() => {
      container.querySelector<HTMLButtonElement>("[data-thread-replies]")!.click();
    });
    expect(onViewThread).toHaveBeenCalledWith(12);
  });

  it("shows its author once a blocked person's message is revealed", () => {
    render(<Message message={message({ user_id: 9, user: { id: 9, name: "Zed" } } as Partial<MessageType>)} isContinuation />);

    act(() => {
      container.querySelector("button")!.click();
    });

    expect(container.querySelector("strong")?.textContent).toBe("Zed");
    expect(container.querySelector("[data-gutter-time]")).toBeNull();
  });
});
