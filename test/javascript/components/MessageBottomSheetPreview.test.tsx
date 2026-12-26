/**
 * The long-press sheet covers the message that was pressed, so, as in
 * Slack, its header shows which message it is for: the author and the
 * first line of the text, cut to one line (PCORE-747).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import type { Message } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LONG_LINE = "A first line that is much longer than a phone is wide ".repeat(4).trim();

const message = (overrides: Partial<Message> = {}) =>
  ({
    id: 12,
    content: `<div>${LONG_LINE}<br>A second line</div><div>Another paragraph</div>`,
    user_id: 2,
    user: { id: 2, name: "Alice Author" },
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as Message;

describe("MessageBottomSheet message preview", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (msg: Message) => {
    act(() => {
      root.render(
        <MemoryRouter>
          <MessageBottomSheet message={msg} currentUserId={1} isOpen onClose={jest.fn()} />
        </MemoryRouter>
      );
    });
  };

  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const preview = () => document.querySelector<HTMLElement>('[data-testid="message-sheet-preview"]')!;
  const accessibleName = () =>
    sheet()
      .getAttribute("aria-labelledby")!
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent?.trim())
      .join(" ");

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

  it("shows the author and the first line of text, truncated to one line", () => {
    render(message());

    const title = document.getElementById(sheet().getAttribute("aria-labelledby")!.split(" ")[0])!;
    expect(title.textContent).toContain("Alice Author");
    expect(title.className).toContain("truncate");
    expect(preview().textContent).toBe(LONG_LINE);
    expect(preview().className).toContain("truncate");
    expect(sheet().textContent).not.toContain("A second line");
  });

  it("is still named as the message's options", () => {
    render(message());

    expect(accessibleName()).toBe(`Message options: Alice Author ${LONG_LINE}`);
  });

  it("names an app's message after the app", () => {
    render(message({ user: null, user_id: null, app: { name: "Deploy bot" } }));

    expect(accessibleName()).toContain("Message options: Deploy bot");
  });

  it("falls back for a poll, an attachment only and a deleted message", () => {
    render(message({ content: "", poll: { question: "Lunch where?" } as Message["poll"] }));
    expect(preview().textContent).toBe("Lunch where?");

    render(message({ content: '<figure><img src="/x.png"></figure>' }));
    expect(preview().textContent).toBe("Attachment");

    render(message({ deleted: true }));
    expect(preview().textContent).toBe("This message was deleted");
  });
});
