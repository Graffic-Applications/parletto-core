/**
 * Single keys on the keyboard-focused message, as Slack (PCORE-948): E
 * edits, R reacts, T opens the thread, P pins, A saves, M marks unread and
 * Delete/Backspace deletes, and S forwards (PCORE-962), with the message
 * menu's own checks. U and F, Slack's current letters for mark unread and
 * forward, do the same as M and S (PCORE-970). Keys typed
 * in the composer, or with a dialog open, do nothing.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { messageRowActionForKey } from "../../../app/javascript/react/lib/utils/messageFocus";
import { KEYBOARD_SHORTCUTS } from "../../../app/javascript/react/components/dialogs/KeyboardShortcutsDialog";
import type { Message } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

jest.mock("emoji-picker-react", () => {
  const actual = jest.requireActual("emoji-picker-react");
  return {
    ...actual,
    __esModule: true,
    default: () => <div data-testid="emoji-picker" />,
  };
});

const mockTogglePin = jest.fn();
let mockHasPins = true;
jest.mock("../../../app/javascript/react/contexts/ChannelPinsContext", () => ({
  ...jest.requireActual("../../../app/javascript/react/contexts/ChannelPinsContext"),
  useChannelPins: () =>
    mockHasPins
      ? { isPinned: () => false, togglePin: mockTogglePin, place: "channel" }
      : undefined,
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    search: jest.fn().mockResolvedValue({ channels: [], direct_messages: [] }),
  },
}));

const mockToggleSave = jest.fn();
jest.mock("../../../app/javascript/react/contexts/SavedMessagesContext", () => ({
  useSavedMessages: () => ({
    isSaved: () => false,
    isCompleted: () => false,
    toggleSave: mockToggleSave,
    setCompleted: jest.fn(),
  }),
}));

const message = (overrides: Partial<Message> = {}): Message =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 1,
    user: { id: 1, name: "Ada" },
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as Message;

const waitFor = async (check: () => void, timeout = 5000) => {
  const start = Date.now();
  for (;;) {
    try {
      check();
      return;
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
    }
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
};

const keydown = (init: KeyboardEventInit) =>
  new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

describe("single keys on the focused message", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onEdit: jest.Mock;
  let onDelete: jest.Mock;
  let onViewThread: jest.Mock;
  let onMarkUnread: jest.Mock;

  const render = (
    msg: Message,
    { inThreadPanel = false }: { inThreadPanel?: boolean } = {}
  ) => {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
          <article data-message-id={msg.id} tabIndex={0}>
            <MessageContextMenu
              message={msg}
              currentUserId={1}
              inThreadPanel={inThreadPanel}
              onEdit={onEdit}
              onDelete={onDelete}
              onViewThread={onViewThread}
              onMarkUnread={onMarkUnread}
            />
          </article>
          <form>{React.createElement("trix-editor", { tabIndex: 0 })}</form>
        </MemoryRouter>
      );
    });
  };
  const row = () => container.querySelector<HTMLElement>("article")!;
  const press = (key: string, init: KeyboardEventInit = {}, target: HTMLElement = row()) => {
    const event = keydown({ key, ...init });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };

  beforeEach(() => {
    onEdit = jest.fn();
    onDelete = jest.fn().mockResolvedValue(undefined);
    onViewThread = jest.fn().mockResolvedValue(undefined);
    onMarkUnread = jest.fn();
    mockTogglePin.mockReset();
    mockToggleSave.mockReset();
    mockHasPins = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("E edits your own message", () => {
    render(message());
    expect(press("e").defaultPrevented).toBe(true);
    expect(onEdit).toHaveBeenCalledWith(12);
  });

  it("E does nothing on someone else's message or a poll", () => {
    render(message({ user_id: 2, user: { id: 2, name: "Bea" } } as Partial<Message>));
    expect(press("e").defaultPrevented).toBe(false);
    render(message({ poll: { id: 1 } } as unknown as Partial<Message>));
    press("e");
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("R opens the reaction picker, and Esc gives focus back to the row", async () => {
    render(message());
    row().focus();
    press("r");
    expect(document.querySelector("[data-testid='emoji-picker']")).not.toBeNull();

    act(() => {
      window.dispatchEvent(keydown({ key: "Escape" }));
    });
    expect(document.querySelector("[data-testid='emoji-picker']")).toBeNull();
    expect(document.activeElement).toBe(row());
  });

  it("T opens the thread, but not in the thread panel", () => {
    render(message());
    press("t");
    expect(onViewThread).toHaveBeenCalledWith(12);

    onViewThread.mockClear();
    render(message(), { inThreadPanel: true });
    expect(press("t").defaultPrevented).toBe(false);
    expect(onViewThread).not.toHaveBeenCalled();
  });

  it("P pins or unpins, in the thread panel too, and not outside a channel", () => {
    render(message(), { inThreadPanel: true });
    press("P");
    expect(mockTogglePin).toHaveBeenCalledWith(expect.objectContaining({ id: 12 }));

    mockTogglePin.mockClear();
    mockHasPins = false;
    render(message({ id: 13 }));
    press("p");
    expect(mockTogglePin).not.toHaveBeenCalled();
  });

  it("A saves or unsaves", () => {
    render(message());
    press("a");
    expect(mockToggleSave).toHaveBeenCalledWith(expect.objectContaining({ id: 12 }));
  });

  it("M marks unread from a channel message, not a thread reply or in the panel", () => {
    render(message());
    press("m");
    expect(onMarkUnread).toHaveBeenCalledWith(12);

    onMarkUnread.mockClear();
    render(message({ id: 13, thread_root_id: 12 }));
    press("m");
    render(message(), { inThreadPanel: true });
    press("m");
    expect(onMarkUnread).not.toHaveBeenCalled();
  });

  it("U marks unread too, as M, with M's checks", () => {
    render(message());
    expect(press("u").defaultPrevented).toBe(true);
    expect(onMarkUnread).toHaveBeenCalledWith(12);

    onMarkUnread.mockClear();
    render(message({ id: 13, thread_root_id: 12 }));
    expect(press("u").defaultPrevented).toBe(false);
    render(message(), { inThreadPanel: true });
    expect(press("U").defaultPrevented).toBe(false);
    expect(onMarkUnread).not.toHaveBeenCalled();
  });

  it("F opens Forward too, as S, and focus comes back", async () => {
    render(message({ user_id: 2, user: { id: 2, name: "Bea" } } as Partial<Message>));
    row().focus();
    expect(press("f").defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(document.querySelector("[role='dialog']")?.textContent).toContain(
        "Forward message"
      )
    );
    // The dialog is open: another key does nothing
    expect(press("u").defaultPrevented).toBe(false);
    expect(onMarkUnread).not.toHaveBeenCalled();

    const cancel = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Cancel"
    )!;
    act(() => cancel.click());
    await waitFor(() => expect(document.activeElement).toBe(row()));
  });

  it("Delete and Backspace ask before deleting your own message, and focus comes back", async () => {
    render(message());
    row().focus();
    press("Delete");
    // A person reads the dialog before cancelling it
    await act(async () => {});
    const confirm = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Delete Message"
    );
    expect(confirm).toBeDefined();
    expect(onDelete).not.toHaveBeenCalled();

    const cancel = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Cancel"
    )!;
    act(() => cancel.click());
    await waitFor(() => expect(document.activeElement).toBe(row()));

    press("Backspace");
    const again = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Delete Message"
    )!;
    await act(async () => again.click());
    expect(onDelete).toHaveBeenCalledWith(12);
  });

  it("S opens Forward, on someone else's message too, and focus comes back", async () => {
    render(message({ user_id: 2, user: { id: 2, name: "Bea" } } as Partial<Message>));
    row().focus();
    expect(press("s").defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(document.querySelector("[role='dialog']")?.textContent).toContain(
        "Forward message"
      )
    );

    const cancel = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Cancel"
    )!;
    act(() => cancel.click());
    await waitFor(() => expect(document.activeElement).toBe(row()));
    expect(document.querySelector("[role='dialog']")).toBeNull();
  });

  it("Delete does nothing on someone else's message", () => {
    render(message({ user_id: 2, user: { id: 2, name: "Bea" } } as Partial<Message>));
    expect(press("Delete").defaultPrevented).toBe(false);
    expect(document.querySelector("[role='alertdialog'], [role='dialog']")).toBeNull();
  });

  it("nothing on a deleted message but T", () => {
    render(message({ deleted: true }));
    for (const key of ["e", "r", "p", "a", "m", "u", "s", "f", "Delete"]) {
      expect(press(key).defaultPrevented).toBe(false);
    }
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(mockTogglePin).not.toHaveBeenCalled();
    expect(mockToggleSave).not.toHaveBeenCalled();
    expect(onMarkUnread).not.toHaveBeenCalled();
  });

  it("keys typed in the composer don't act on the message", () => {
    render(message());
    const composer = container.querySelector<HTMLElement>("trix-editor")!;
    for (const key of ["e", "r", "t", "p", "a", "m", "u", "s", "f", "Backspace"]) {
      expect(press(key, {}, composer).defaultPrevented).toBe(false);
    }
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(onEdit).not.toHaveBeenCalled();
    expect(onViewThread).not.toHaveBeenCalled();
    expect(mockTogglePin).not.toHaveBeenCalled();
    expect(mockToggleSave).not.toHaveBeenCalled();
    expect(onMarkUnread).not.toHaveBeenCalled();
  });

  it("keys on a button inside the row, or with a modifier, are not the row's", () => {
    render(message());
    const button = row().querySelector<HTMLElement>("button")!;
    press("t", {}, button);
    press("t", { ctrlKey: true });
    press("t", { metaKey: true });
    press("t", { altKey: true });
    press("T", { shiftKey: true });
    press("t", { repeat: true });
    expect(onViewThread).not.toHaveBeenCalled();
    // ⌘⇧S is Saved, not Forward
    press("S", { metaKey: true, shiftKey: true });
    press("S", { ctrlKey: true, shiftKey: true });
    expect(document.querySelector("[role='dialog']")).toBeNull();
    // Ctrl/⌘+F is the search, Ctrl/⌘+U the upload, not the row's
    press("f", { metaKey: true });
    press("f", { ctrlKey: true });
    press("u", { ctrlKey: true });
    press("U", { shiftKey: true });
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(onMarkUnread).not.toHaveBeenCalled();
  });
});

describe("messageRowActionForKey", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  const rowEvent = (init: KeyboardEventInit) => {
    const row = document.createElement("article");
    row.setAttribute("data-message-id", "1");
    document.body.appendChild(row);
    const event = keydown(init);
    row.dispatchEvent(event);
    return event;
  };

  it("maps the keys", () => {
    expect(messageRowActionForKey(rowEvent({ key: "e" }))).toBe("edit");
    expect(messageRowActionForKey(rowEvent({ key: "R" }))).toBe("react");
    expect(messageRowActionForKey(rowEvent({ key: "t" }))).toBe("thread");
    expect(messageRowActionForKey(rowEvent({ key: "p" }))).toBe("pin");
    expect(messageRowActionForKey(rowEvent({ key: "a" }))).toBe("save");
    expect(messageRowActionForKey(rowEvent({ key: "m" }))).toBe("unread");
    expect(messageRowActionForKey(rowEvent({ key: "u" }))).toBe("unread");
    expect(messageRowActionForKey(rowEvent({ key: "S" }))).toBe("forward");
    expect(messageRowActionForKey(rowEvent({ key: "F" }))).toBe("forward");
    expect(messageRowActionForKey(rowEvent({ key: "Delete" }))).toBe("delete");
    expect(messageRowActionForKey(rowEvent({ key: "Backspace" }))).toBe("delete");
    expect(messageRowActionForKey(rowEvent({ key: "x" }))).toBeNull();
  });

  it("does nothing while a dialog is open", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    expect(messageRowActionForKey(rowEvent({ key: "e" }))).toBeNull();
  });
});

describe("the keyboard shortcuts dialog", () => {
  it("lists the keys under Messages", () => {
    const messages = KEYBOARD_SHORTCUTS.find((s) => s.title === "Messages")!;
    const keys = messages.shortcuts.flatMap((s) => s.combos.map((c) => c.join("+")));
    for (const key of ["E", "R", "T", "P", "A", "M", "U", "S", "F", "Delete", "Backspace"]) {
      expect(keys).toContain(key);
    }
  });
});
