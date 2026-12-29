/**
 * Settings → Appearance → Message display: Compact (PCORE-864) drops the
 * avatar, puts the name and time inline before the text, and tightens the
 * rows; a continuation row has only its text, with the time in the gutter
 * on hover. Clean, the default, is the layout as before.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mockMessageDisplay: string | undefined;
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Al", message_display: mockMessageDisplay },
  }),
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

const createdAt = "2026-12-13T15:07:00Z";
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

describe("the compact message display", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };
  const article = () => container.querySelector("article")!;
  const header = () =>
    container.querySelector<HTMLElement>("[data-author-name]")?.closest("div.float-left");

  beforeEach(() => {
    mockMessageDisplay = "compact";
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("has no avatar, and the name and time inline before the text", () => {
    render(<Message message={message()} currentUserId={1} />);

    expect(container.querySelector("img")).toBeNull();
    // No initial circle either
    expect(container.querySelector(".rounded-full.w-9:not([data-swipe-reply-icon])")).toBeNull();
    expect(container.querySelector("[data-author-name]")?.textContent).toBe("Bea");
    // The header floats in the same block as the text, ahead of it
    const head = header()!;
    expect(head).not.toBeNull();
    expect(head.querySelector("[data-message-time]")).not.toBeNull();
    const prose = container.querySelector(".message-prose")!;
    expect(head.parentElement).toBe(prose.parentElement);
    expect(head.parentElement!.className).toContain("flow-root");
    expect(
      head.compareDocumentPosition(prose) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(prose.textContent).toBe("Second thought");
    // The hover actions stay after the time
    expect(
      container.querySelector("[role=toolbar]")?.getAttribute("data-placement")
    ).toBe("after-time");
    expect(article().getAttribute("aria-label")).toMatch(/^Bea, /);
  });

  it("shows only the text on a continuation row, the time in the gutter", () => {
    render(<Message message={message()} isContinuation hasContinuation />);

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("strong")).toBeNull();
    expect(container.querySelector("[data-message-time]")).toBeNull();
    const gutter = container.querySelector("[data-gutter-time]")!;
    expect(gutter.className).toContain("opacity-0");
    expect(gutter.className).toContain("group-hover:opacity-100");
    expect(container.querySelector(".message-prose")?.textContent).toBe(
      "Second thought"
    );
    // 1px above and below: 2px between grouped rows
    expect(article().className).toContain("pt-px");
    expect(article().className).toContain("pb-px");
    // No empty reactions row spacing it out
    expect(container.querySelector(".mt-1, .mt-2")).toBeNull();
  });

  it("keeps reactions and the thread link", () => {
    const onReact = jest.fn();
    render(
      <Message
        message={message({
          reply_count: 2,
          reactions: [{ emoji: "👍", users: [{ id: 1, name: "Al" }] }],
        } as Partial<MessageType>)}
        onReact={onReact}
      />
    );

    expect(container.querySelector("[data-thread-replies]")?.textContent).toContain(
      "2 replies"
    );
    act(() => {
      container.querySelector<HTMLButtonElement>("button[title='Al']")!.click();
    });
    expect(onReact).toHaveBeenCalledWith(12, "👍");
  });

  it("keeps the avatar and the name above the text in Clean", () => {
    for (const display of [undefined, "clean"]) {
      mockMessageDisplay = display;
      render(<Message message={message({ id: 13 })} hasContinuation />);

      expect(container.querySelector("img")?.getAttribute("src")).toBe("/bea.png");
      expect(header()).toBeFalsy();
      expect(container.querySelector(".flow-root")).toBeNull();
      expect(article().className).toContain("pt-4");
      expect(article().className).toContain("pb-1");
    }
  });
});
