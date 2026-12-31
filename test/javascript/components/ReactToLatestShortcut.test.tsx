/**
 * Cmd/Ctrl+Shift+\ in a composer opens the hover bar's reaction picker on
 * the newest message (the newest reply, in a thread's composer), as Slack.
 * Picking an emoji or Escape closes it and puts focus back in the composer.
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PickerProps } from "emoji-picker-react";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import { useReactToLatestShortcut } from "../../../app/javascript/react/lib/hooks/useReactToLatestShortcut";
import {
  OPEN_REACTION_PICKER_EVENT,
  REACTION_TRIGGER_ATTR,
  openReactionPickerOnLatest,
  shouldReactToLatestOnKey,
} from "../../../app/javascript/react/lib/utils/reactToLatestMessage";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me", notification_keywords: [] } }),
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { addReaction: jest.fn(), removeReaction: jest.fn() },
}));

let mockPickerProps: PickerProps | null = null;
jest.mock("emoji-picker-react", () => {
  const actual = jest.requireActual("emoji-picker-react");
  return {
    ...actual,
    __esModule: true,
    default: (props: PickerProps) => {
      mockPickerProps = props;
      return <div data-testid="emoji-picker" />;
    },
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const keydown = (init: KeyboardEventInit) =>
  new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

const message = (overrides: Partial<Message> = {}) =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-12-30T10:00:00Z",
    updated_at: "2026-12-30T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as Message;

describe("shouldReactToLatestOnKey", () => {
  it("takes Ctrl or Cmd with Shift and the \\ key, by code on any layout", () => {
    expect(shouldReactToLatestOnKey(keydown({ code: "Backslash", key: "|", ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(shouldReactToLatestOnKey(keydown({ code: "Backslash", key: "|", metaKey: true, shiftKey: true }))).toBe(true);
    // A German layout's key there is #, still Backslash by code
    expect(shouldReactToLatestOnKey(keydown({ code: "Backslash", key: "'", ctrlKey: true, shiftKey: true }))).toBe(true);
  });

  it("ignores other keys, missing modifiers, Alt and composition", () => {
    expect(shouldReactToLatestOnKey(keydown({ code: "Slash", key: "?", ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(shouldReactToLatestOnKey(keydown({ code: "Backslash", key: "\\", ctrlKey: true }))).toBe(false);
    expect(shouldReactToLatestOnKey(keydown({ code: "Backslash", key: "|", shiftKey: true }))).toBe(false);
    expect(
      shouldReactToLatestOnKey(keydown({ code: "Backslash", key: "|", ctrlKey: true, shiftKey: true, altKey: true }))
    ).toBe(false);
    expect(
      shouldReactToLatestOnKey(keydown({ code: "Backslash", key: "|", ctrlKey: true, shiftKey: true, isComposing: true }))
    ).toBe(false);
  });
});

describe("openReactionPickerOnLatest", () => {
  const row = (id: number, withTrigger = true) =>
    `<article data-message-id="${id}">${withTrigger ? `<button ${REACTION_TRIGGER_ATTR}></button>` : ""}</article>`;

  // The channel's list and an open thread hold different messages; each
  // composer looks only in its own
  const setUp = () => {
    document.body.innerHTML = `
      <div id="list">${row(1)}${row(2)}${row(3, false)}</div>
      <div id="thread">${row(2)}${row(20)}${row(21)}</div>`;
    const opened: { id: string | null; returnFocusTo: unknown }[] = [];
    document.querySelectorAll(`[${REACTION_TRIGGER_ATTR}]`).forEach((button) =>
      button.addEventListener(OPEN_REACTION_PICKER_EVENT, (event) =>
        opened.push({
          id: button.closest("[data-message-id]")!.getAttribute("data-message-id"),
          returnFocusTo: (event as CustomEvent).detail.returnFocusTo,
        })
      )
    );
    return opened;
  };

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("opens the newest channel message with a reaction button", () => {
    const opened = setUp();
    const composer = document.createElement("div");

    const ok = openReactionPickerOnLatest(
      document.getElementById("list"),
      [message({ id: 1 }), message({ id: 2 }), message({ id: 3 })],
      composer
    );

    // 3 is a system line, without the hover bar
    expect(ok).toBe(true);
    expect(opened).toEqual([{ id: "2", returnFocusTo: composer }]);
  });

  it("opens the thread's newest reply, not the channel's message", () => {
    const opened = setUp();

    openReactionPickerOnLatest(
      document.getElementById("thread"),
      [message({ id: 2 }), message({ id: 20, thread_root_id: 2 }), message({ id: 21, thread_root_id: 2 })],
      null
    );

    expect(opened.map((o) => o.id)).toEqual(["21"]);
  });

  it("skips deleted messages, and is false with nothing to react to", () => {
    const opened = setUp();
    const thread = document.getElementById("thread");

    openReactionPickerOnLatest(thread, [message({ id: 20 }), message({ id: 21, deleted: true } as Partial<Message>)], null);
    expect(opened.map((o) => o.id)).toEqual(["20"]);

    expect(openReactionPickerOnLatest(thread, [], null)).toBe(false);
    expect(openReactionPickerOnLatest(null, [message({ id: 20 })], null)).toBe(false);
  });
});

describe("useReactToLatestShortcut", () => {
  let container: HTMLDivElement;
  let root: Root;

  const Form: React.FC<{ onReactLatest?: (editor: HTMLElement) => boolean }> = ({ onReactLatest }) => {
    const formRef = useRef<HTMLFormElement>(null);
    useReactToLatestShortcut(formRef, onReactLatest);
    return (
      <form ref={formRef}>
        <trix-editor id="composer" contenteditable="" />
      </form>
    );
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("calls onReactLatest with the editor and keeps the \\ out of it", () => {
    const onReactLatest = jest.fn(() => true);
    act(() => root.render(<Form onReactLatest={onReactLatest} />));
    const editor = document.getElementById("composer")!;

    const event = keydown({ code: "Backslash", key: "|", metaKey: true, shiftKey: true });
    editor.dispatchEvent(event);

    expect(onReactLatest).toHaveBeenCalledWith(editor);
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves other keys alone, and does nothing without a handler", () => {
    const onReactLatest = jest.fn(() => true);
    act(() => root.render(<Form onReactLatest={onReactLatest} />));
    const editor = document.getElementById("composer")!;

    const plain = keydown({ code: "Backslash", key: "\\" });
    editor.dispatchEvent(plain);
    expect(onReactLatest).not.toHaveBeenCalled();
    expect(plain.defaultPrevented).toBe(false);

    act(() => root.render(<Form />));
    const shortcut = keydown({ code: "Backslash", key: "|", ctrlKey: true, shiftKey: true });
    editor.dispatchEvent(shortcut);
    expect(shortcut.defaultPrevented).toBe(false);
  });
});

describe("the picker opened by the shortcut", () => {
  let container: HTMLDivElement;
  let root: Root;
  let composer: HTMLElement;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
            <Routes>
              <Route path="/organizations/:organizationId/channels/:id" element={element} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const picker = () => document.querySelector("[data-testid='emoji-picker']");

  const openFromComposer = () => {
    render(
      <article data-message-id="12">
        <MessageContextMenu message={message()} currentUserId={1} />
      </article>
    );
    act(() => {
      openReactionPickerOnLatest(container, [message()], composer);
    });
  };

  beforeEach(() => {
    mockPickerProps = null;
    (messagesService.addReaction as jest.Mock).mockReset().mockResolvedValue({});
    composer = document.createElement("trix-editor");
    composer.setAttribute("contenteditable", "");
    document.body.appendChild(composer);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  it("opens the message's Add reaction picker with its search focused", () => {
    openFromComposer();

    expect(picker()).not.toBeNull();
    expect(mockPickerProps?.autoFocusSearch).toBe(true);
  });

  it("adds the picked reaction and puts focus back in the composer", async () => {
    openFromComposer();

    await act(async () => {
      mockPickerProps!.onEmojiClick!(
        { emoji: "👍", isCustom: false } as never,
        new MouseEvent("click")
      );
    });

    expect(messagesService.addReaction).toHaveBeenCalledWith(3, 12, "👍");
    expect(picker()).toBeNull();
    expect(document.activeElement).toBe(composer);
  });

  it("closes on Escape and puts focus back in the composer, leaving the thread open", () => {
    openFromComposer();
    const threadEscape = jest.fn();
    window.addEventListener("keydown", threadEscape);

    const event = keydown({ key: "Escape" });
    act(() => {
      document.body.dispatchEvent(event);
    });
    window.removeEventListener("keydown", threadEscape);

    expect(picker()).toBeNull();
    expect(document.activeElement).toBe(composer);
    expect(event.defaultPrevented).toBe(true);
    expect(threadEscape).not.toHaveBeenCalled();
  });

  it("keeps the search unfocused when opened with the mouse", () => {
    render(<MessageContextMenu message={message()} currentUserId={1} />);
    const button = container.querySelector<HTMLButtonElement>("button[aria-label='Add reaction']")!;

    act(() => button.click());

    expect(picker()).not.toBeNull();
    expect(mockPickerProps?.autoFocusSearch).toBe(false);
  });
});
