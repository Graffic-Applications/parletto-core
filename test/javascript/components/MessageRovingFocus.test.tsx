/**
 * Messages reached from the keyboard, as Slack: Shift+Tab in the composer
 * focuses the newest message, ↑/↓ move between them, Home/End go to the
 * ends, Esc or Tab return to the composer. One row at a time is tabbable.
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { ThreadRepliesList } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadRepliesList";
import { useMessageRovingFocus } from "../../../app/javascript/react/lib/hooks/useMessageRovingFocus";
import { useFocusMessagesShortcut } from "../../../app/javascript/react/lib/hooks/useFocusMessagesShortcut";
import { shouldFocusMessagesOnKey } from "../../../app/javascript/react/lib/utils/messageFocus";
import { KEYBOARD_SHORTCUTS } from "../../../app/javascript/react/components/dialogs/KeyboardShortcutsDialog";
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

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { delete: jest.fn() },
}));

const keydown = (init: KeyboardEventInit) =>
  new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

const message = (
  id: number,
  overrides: Partial<MessageType> = {}
): MessageType => ({
  id,
  content: `<p>Message ${id}</p>`,
  user_id: 1,
  channel_id: 3,
  thread_root_id: id === 1 ? null : 1,
  created_at: "2026-10-22T10:32:00Z",
  updated_at: "2026-10-22T10:32:00Z",
  user: {
    id: 1,
    name: "Ana",
    email: "ana@example.com",
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
  },
  ...overrides,
});

describe("shouldFocusMessagesOnKey", () => {
  it("takes plain Shift+Tab only", () => {
    expect(shouldFocusMessagesOnKey(keydown({ key: "Tab", shiftKey: true }))).toBe(true);
    expect(shouldFocusMessagesOnKey(keydown({ key: "Tab" }))).toBe(false);
    expect(
      shouldFocusMessagesOnKey(keydown({ key: "Tab", shiftKey: true, ctrlKey: true }))
    ).toBe(false);
    expect(
      shouldFocusMessagesOnKey(keydown({ key: "Tab", shiftKey: true, altKey: true }))
    ).toBe(false);
    expect(
      shouldFocusMessagesOnKey(keydown({ key: "Tab", shiftKey: true, isComposing: true }))
    ).toBe(false);
  });

  it("leaves a Shift+Tab an autocomplete list has taken", () => {
    const event = keydown({ key: "Tab", shiftKey: true });
    event.preventDefault();
    expect(shouldFocusMessagesOnKey(event)).toBe(false);
  });
});

describe("roving focus on a thread's messages", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onLoadOlder: jest.Mock;

  const Harness: React.FC<{ replies: MessageType[]; withOlder?: boolean }> = ({
    replies,
    withOlder = false,
  }) => {
    const repliesRef = useRef<HTMLDivElement>(null);
    const formRef = useRef<HTMLFormElement>(null);
    const focusLatest = useMessageRovingFocus(repliesRef, {
      getComposer: () =>
        formRef.current?.querySelector<HTMLElement>("trix-editor") ?? null,
      onReachStart: withOlder ? onLoadOlder : undefined,
    });
    useFocusMessagesShortcut(formRef, focusLatest);
    return (
      <>
        <ThreadRepliesList
          rootMessage={message(1, { content: "<p>The root</p>" })}
          replies={replies}
          channelId={3}
          organizationId={1}
          repliesContainerRef={repliesRef}
          onImageClick={() => {}}
          onEdit={() => {}}
          deleteReply={async () => {}}
          onLoadOlder={withOlder ? onLoadOlder : undefined}
        />
        <form ref={formRef}>
          {React.createElement("trix-editor", { tabIndex: 0 })}
        </form>
      </>
    );
  };

  const rows = () =>
    Array.from(container.querySelectorAll<HTMLElement>("article[data-message-id]"));
  const editor = () => container.querySelector<HTMLElement>("trix-editor")!;
  const focusedId = () =>
    (document.activeElement as HTMLElement | null)?.getAttribute("data-message-id");
  const press = (target: Element, init: KeyboardEventInit) => {
    const event = keydown(init);
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };
  const pressOnFocused = (init: KeyboardEventInit) =>
    press(document.activeElement!, init);

  const render = (replies: MessageType[], withOlder = false) =>
    act(() => {
      root.render(<Harness replies={replies} withOlder={withOlder} />);
    });

  beforeEach(() => {
    onLoadOlder = jest.fn();
    Element.prototype.scrollIntoView = jest.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("Shift+Tab in the composer focuses the newest message", () => {
    render([message(2), message(3)]);
    editor().focus();

    const event = press(editor(), { key: "Tab", shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(focusedId()).toBe("3");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("no row is tabbable until one is focused, then only that one", () => {
    render([message(2), message(3), message(4)]);
    expect(rows().filter((r) => r.hasAttribute("tabindex"))).toHaveLength(0);

    press(editor(), { key: "Tab", shiftKey: true });
    pressOnFocused({ key: "ArrowUp" });

    const tabbable = rows().filter((r) => r.hasAttribute("tabindex"));
    expect(tabbable.map((r) => r.dataset.messageId)).toEqual(["3"]);
    expect(tabbable[0].getAttribute("tabindex")).toBe("0");
  });

  it("↑ and ↓ move to the older and newer message, stopping at the ends", () => {
    render([message(2), message(3)]);
    press(editor(), { key: "Tab", shiftKey: true });

    expect(pressOnFocused({ key: "ArrowUp" }).defaultPrevented).toBe(true);
    expect(focusedId()).toBe("2");
    pressOnFocused({ key: "ArrowUp" });
    expect(focusedId()).toBe("1");
    pressOnFocused({ key: "ArrowUp" });
    expect(focusedId()).toBe("1");
    pressOnFocused({ key: "ArrowDown" });
    expect(focusedId()).toBe("2");
    pressOnFocused({ key: "ArrowDown" });
    pressOnFocused({ key: "ArrowDown" });
    expect(focusedId()).toBe("3");
  });

  it("Home and End go to the first and last loaded message", () => {
    render([message(2), message(3), message(4)]);
    press(editor(), { key: "Tab", shiftKey: true });

    pressOnFocused({ key: "Home" });
    expect(focusedId()).toBe("1");
    pressOnFocused({ key: "End" });
    expect(focusedId()).toBe("4");
  });

  it("loads older replies on reaching the top", () => {
    render([message(5), message(6)], true);
    press(editor(), { key: "Tab", shiftKey: true });

    pressOnFocused({ key: "ArrowUp" });
    expect(onLoadOlder).not.toHaveBeenCalled();
    pressOnFocused({ key: "ArrowUp" });
    expect(focusedId()).toBe("1");
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
  });

  it("Esc and Tab return to the composer, and keep Esc from the thread panel", () => {
    render([message(2)]);
    press(editor(), { key: "Tab", shiftKey: true });

    const esc = pressOnFocused({ key: "Escape" });
    expect(esc.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(editor());

    press(editor(), { key: "Tab", shiftKey: true });
    const tab = pressOnFocused({ key: "Tab" });
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(editor());
  });

  it("Esc goes to the composer even when the row was reached otherwise", () => {
    render([message(2)]);
    // Tab onto a row that was made tabbable before, not from the composer
    rows()[1].setAttribute("tabindex", "0");
    act(() => rows()[1].focus());

    pressOnFocused({ key: "Escape" });
    expect(document.activeElement).toBe(editor());
  });

  it("leaves keys on a button inside a row, and Shift+Tab on a row, alone", () => {
    render([message(2), message(3, { deleted: true })]);
    press(editor(), { key: "Tab", shiftKey: true });
    const button = rows()[1].querySelector("button");
    expect(button).not.toBeNull();

    expect(press(button!, { key: "ArrowUp" }).defaultPrevented).toBe(false);
    expect(pressOnFocused({ key: "Tab", shiftKey: true }).defaultPrevented).toBe(false);
    expect(pressOnFocused({ key: "ArrowUp", altKey: true }).defaultPrevented).toBe(false);
    // Mod+. and Mod+Shift+I (the pane keys) and Mod+Esc pass through
    expect(pressOnFocused({ key: ".", metaKey: true }).defaultPrevented).toBe(false);
    expect(pressOnFocused({ key: ".", ctrlKey: true }).defaultPrevented).toBe(false);
    expect(
      pressOnFocused({ key: "I", metaKey: true, shiftKey: true }).defaultPrevented
    ).toBe(false);
    expect(pressOnFocused({ key: "Escape", ctrlKey: true }).defaultPrevented).toBe(false);
    expect(focusedId()).toBe("3");
  });

  it("the row is described by its text, after its author and time", () => {
    render([message(2, { content: "<p>Lunch at noon?</p>" })]);
    const row = rows()[1];

    expect(row.getAttribute("aria-label")).toMatch(/^Ana, /);
    const description = document.getElementById(row.getAttribute("aria-describedby")!);
    expect(description?.textContent).toContain("Lunch at noon?");
    expect(row.className).toContain("focus-visible:ring-2");
  });

  it("the keyboard shortcuts dialog lists the keys under Messages", () => {
    const section = KEYBOARD_SHORTCUTS.find((s) => s.title === "Messages");
    // The single-key actions (PCORE-948) follow these
    expect(section?.shortcuts.map((s) => s.combos).slice(0, 4)).toEqual([
      [["Shift", "Tab"]],
      [["↑"], ["↓"]],
      [["Home"], ["End"]],
      [["Esc"], ["Tab"]],
    ]);
  });
});
