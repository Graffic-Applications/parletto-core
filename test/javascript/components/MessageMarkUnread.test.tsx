/**
 * PCORE-225: "Mark unread" in the message menu (desktop) and the phone
 * bottom sheet, for channel messages only.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import type { Message } from "../../../app/javascript/react/types";
import { openMoreMenu } from "../support/messageMoreMenu";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = (overrides: Partial<Message> = {}) =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 2,
    user: { id: 2, name: "Bea" },
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as Message;

const button = (label: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.getAttribute("aria-label") === label || b.textContent === label
  );

describe("Mark unread menu item", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>{element}</MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  it("marks unread from the message in the desktop menu", async () => {
    const onMarkUnread = jest.fn();
    render(<MessageContextMenu message={message()} currentUserId={1} onMarkUnread={onMarkUnread} />);
    await openMoreMenu();

    act(() => button("Mark unread")!.click());

    expect(onMarkUnread).toHaveBeenCalledWith(12);
  });

  it("marks unread from the phone sheet and closes it", () => {
    const onMarkUnread = jest.fn();
    const onClose = jest.fn();
    render(
      <MessageBottomSheet
        message={message()}
        currentUserId={1}
        isOpen
        onClose={onClose}
        onMarkUnread={onMarkUnread}
      />
    );

    act(() => button("Mark unread")!.click());
    expect(onMarkUnread).toHaveBeenCalledWith(12);
    act(() => jest.advanceTimersByTime(300));
    expect(onClose).toHaveBeenCalled();
  });

  it("is offered for your own messages too", async () => {
    render(<MessageContextMenu message={message({ user_id: 1 })} currentUserId={1} onMarkUnread={jest.fn()} />);
    await openMoreMenu();
    expect(button("Mark unread")).toBeDefined();
  });

  it("is not offered for replies, deleted messages, in the thread panel or without a handler", async () => {
    const cases: React.ReactElement[] = [
      <MessageContextMenu message={message({ thread_root_id: 5 })} currentUserId={1} onMarkUnread={jest.fn()} />,
      <MessageContextMenu message={message({ deleted: true })} currentUserId={1} onMarkUnread={jest.fn()} />,
      <MessageContextMenu message={message()} currentUserId={1} inThreadPanel onMarkUnread={jest.fn()} />,
      <MessageContextMenu message={message()} currentUserId={1} />,
      <MessageBottomSheet message={message({ thread_root_id: 5 })} currentUserId={1} isOpen onClose={jest.fn()} onMarkUnread={jest.fn()} />,
      <MessageBottomSheet message={message()} currentUserId={1} isOpen onClose={jest.fn()} />,
    ];
    for (const element of cases) {
      render(element);
      await openMoreMenu();
      expect(button("Mark unread")).toBeUndefined();
    }
  });
});
