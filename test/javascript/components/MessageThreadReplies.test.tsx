/**
 * The parent message's reply row, Slack style: "N replies", bold with
 * "M new" while the viewer has replies they haven't seen, and when the last
 * reply came. Reading the channel leaves it; only opening the thread clears
 * it (mark_read broadcasts thread_unread_counts 0).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

const message = (overrides: Partial<MessageType> = {}) =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 2,
    user: { id: 2, name: "Bea" },
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-11-12T10:00:00Z",
    updated_at: "2026-11-12T10:00:00Z",
    reactions: [],
    reply_count: 3,
    ...overrides,
  }) as unknown as MessageType;

describe("Thread reply row", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date("2026-11-17T12:00:00Z"), advanceTimers: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  const render = (props: Partial<MessageType>, onViewThread = jest.fn()) => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <Message message={message(props)} onViewThread={onViewThread} />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    return onViewThread;
  };

  const row = () => container.querySelector<HTMLButtonElement>("[data-thread-replies]");

  it("shows the reply count, the new replies and the last reply's time, and opens the thread", () => {
    const onViewThread = render({
      thread_unread_count: 2,
      last_reply_at: "2026-11-17T11:55:00Z",
    });

    expect(row()?.textContent).toBe("3 replies2 newLast reply 5 minutes ago");
    expect(row()?.querySelector("[data-thread-new]")?.textContent).toBe("2 new");
    expect(row()?.querySelector(".font-bold")?.textContent).toBe("3 replies");

    act(() => row()!.click());
    expect(onViewThread).toHaveBeenCalledWith(12);
  });

  it("is plain without new replies", () => {
    render({ reply_count: 1, thread_unread_count: 0, last_reply_at: "2026-11-17T09:00:00Z" });

    expect(row()?.textContent).toBe("1 replyLast reply about 3 hours ago");
    expect(row()?.querySelector("[data-thread-new]")).toBeNull();
    expect(row()?.querySelector(".font-bold")).toBeNull();
  });

  it("is absent without replies", () => {
    render({ reply_count: 0 });

    expect(row()).toBeNull();
  });
});
