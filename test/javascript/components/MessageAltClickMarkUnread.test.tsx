/**
 * Alt+click (Option+click) on a message row marks the channel unread from
 * that message, as Slack and "Mark unread" in its menu do (PCORE-936).
 * Links, buttons, reactions and images keep their own click, and a text
 * selection is left alone.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 } }),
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

const message = (overrides: Partial<MessageType> = {}): MessageType =>
  ({
    id: 42,
    content:
      '<div><span id="text">Hello</span> <a id="link" href="https://example.com/file.pdf"><strong id="in-link">file</strong></a></div>',
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-12-13T10:00:00Z",
    updated_at: "2026-12-13T10:00:00Z",
    user: { id: 2, name: "Pat" },
    reactions: [{ emoji: "👍", users: [{ id: 2, name: "Pat" }] }],
    reply_count: 2,
    ...overrides,
  }) as unknown as MessageType;

describe("Alt+click on a message", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onMarkUnread: jest.Mock;

  const render = (
    msg: MessageType = message(),
    props: Partial<React.ComponentProps<typeof Message>> = {}
  ) =>
    act(() => {
      root.render(
        <Message
          message={msg}
          currentUserId={1}
          onMarkUnread={onMarkUnread}
          onViewThread={jest.fn()}
          {...props}
        />
      );
    });

  // Returns whether the click's default action was prevented
  const click = (target: Element, init: MouseEventInit = {}) => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
    act(() => {
      target.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };

  const byId = (id: string) => container.querySelector(`#${id}`)!;
  const row = () => container.querySelector("article")!;

  beforeEach(() => {
    onMarkUnread = jest.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    act(() => root.unmount());
    container.remove();
  });

  it("does nothing on a plain click", () => {
    render();
    click(byId("text"));
    click(row());
    expect(onMarkUnread).not.toHaveBeenCalled();
  });

  it("marks unread from the message on Alt+click on its text or row", () => {
    render();
    expect(click(byId("text"), { altKey: true })).toBe(true);
    expect(onMarkUnread).toHaveBeenCalledWith(42);
    click(row(), { altKey: true });
    expect(onMarkUnread).toHaveBeenCalledTimes(2);
  });

  it("leaves a link to itself, without downloading it", () => {
    render();
    expect(click(byId("link"), { altKey: true })).toBe(true);
    expect(click(byId("in-link"), { altKey: true })).toBe(true);
    expect(onMarkUnread).not.toHaveBeenCalled();
  });

  it("leaves buttons, reactions and the thread replies to themselves", () => {
    render();
    const buttons = Array.from(row().querySelectorAll("button"));
    expect(buttons.some((b) => b.hasAttribute("data-thread-replies"))).toBe(true);
    expect(buttons.some((b) => b.textContent?.includes("👍"))).toBe(true);
    for (const b of buttons) click(b, { altKey: true });
    click(row().querySelector("[data-thread-replies] span")!, { altKey: true });
    expect(onMarkUnread).not.toHaveBeenCalled();
  });

  it("does nothing while text is selected", () => {
    render();
    const range = document.createRange();
    range.selectNodeContents(byId("text"));
    window.getSelection()!.addRange(range);

    click(byId("text"), { altKey: true });
    expect(onMarkUnread).not.toHaveBeenCalled();
  });

  it("does nothing with another modifier held too", () => {
    render();
    click(byId("text"), { altKey: true, shiftKey: true });
    click(byId("text"), { altKey: true, metaKey: true });
    expect(onMarkUnread).not.toHaveBeenCalled();
  });

  it("does nothing where the menu has no Mark unread", () => {
    render(message(), { inThreadPanel: true });
    click(byId("text"), { altKey: true });
    render(message({ thread_root_id: 7 }));
    click(byId("text"), { altKey: true });
    render(message(), { onMarkUnread: undefined });
    click(byId("text"), { altKey: true });
    expect(onMarkUnread).not.toHaveBeenCalled();
  });
});
