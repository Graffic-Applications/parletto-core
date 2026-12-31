/**
 * "?" outside a text field, or Ctrl/Cmd+/ anywhere, opens the
 * "Keyboard shortcuts" dialog. Cmd shows on macOS and Ctrl elsewhere, and the
 * slash commands come from the composer's own list.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { KeyboardShortcutsProvider } from "../../../app/javascript/react/contexts/KeyboardShortcutsContext";
import {
  formatShortcutKey,
  KEYBOARD_SHORTCUTS,
} from "../../../app/javascript/react/components/dialogs/KeyboardShortcutsDialog";
import {
  isTypingTarget,
  shortcutsHelpKey,
} from "../../../app/javascript/react/lib/hooks/useKeyboardShortcutsHelp";
import { SLASH_COMMANDS } from "../../../app/javascript/react/lib/utils/slashCommands";
import { UserSettingsPage } from "../../../app/javascript/react/components/pages/UserSettingsPage";

let mockUser: { id: number } | null = { id: 1 };
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));
jest.mock("../../../app/javascript/react/components/forms/UserSettingsForm", () => ({
  UserSettingsForm: () => null,
}));
jest.mock("../../../app/javascript/react/components/pages/UserSettingsNotificationsPage", () => ({
  UserSettingsNotificationsPage: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const keydown = (init: KeyboardEventInit) =>
  new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

const setPlatform = (platform: string) =>
  Object.defineProperty(window.navigator, "platform", { value: platform, configurable: true });

describe("shortcutsHelpKey", () => {
  it('takes "?" with or without Shift, and Ctrl or Cmd with "/"', () => {
    expect(shortcutsHelpKey(keydown({ key: "?", shiftKey: true }))).toBe("question");
    expect(shortcutsHelpKey(keydown({ key: "?" }))).toBe("question");
    expect(shortcutsHelpKey(keydown({ key: "/", ctrlKey: true }))).toBe("mod-slash");
    expect(shortcutsHelpKey(keydown({ key: "/", metaKey: true }))).toBe("mod-slash");
  });

  it('ignores "/" alone, Ctrl+?, Alt and composition', () => {
    expect(shortcutsHelpKey(keydown({ key: "/" }))).toBeNull();
    expect(shortcutsHelpKey(keydown({ key: "?", ctrlKey: true }))).toBeNull();
    expect(shortcutsHelpKey(keydown({ key: "?", altKey: true }))).toBeNull();
    expect(shortcutsHelpKey(keydown({ key: "?", isComposing: true }))).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("is true in inputs, textareas, selects, Trix and contenteditable", () => {
    const html = `
      <input id="i"><textarea id="t"></textarea><select id="s"></select>
      <trix-editor id="trix" contenteditable=""><div><span id="in-trix">x</span></div></trix-editor>
      <div contenteditable="true"><b id="in-ce">x</b></div>
      <div contenteditable="false"><b id="not-ce">x</b></div>
      <button id="b">x</button>`;
    document.body.innerHTML = html;
    const el = (id: string) => document.getElementById(id);

    ["i", "t", "s", "trix", "in-trix", "in-ce"].forEach((id) =>
      expect([id, isTypingTarget(el(id))]).toEqual([id, true])
    );
    ["not-ce", "b"].forEach((id) =>
      expect([id, isTypingTarget(el(id))]).toEqual([id, false])
    );
    expect(isTypingTarget(document.body)).toBe(false);
    expect(isTypingTarget(window)).toBe(false);
    document.body.innerHTML = "";
  });
});

describe("formatShortcutKey", () => {
  it("shows Cmd on macOS and Ctrl elsewhere", () => {
    expect(formatShortcutKey("Mod", true)).toBe("⌘");
    expect(formatShortcutKey("Mod", false)).toBe("Ctrl");
    expect(formatShortcutKey("K", true)).toBe("K");
  });
});

describe("KeyboardShortcutsProvider", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalPlatform = window.navigator.platform;

  beforeEach(() => {
    mockUser = { id: 1 };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
    setPlatform(originalPlatform);
  });

  const render = (children: React.ReactNode = <p>Page</p>) =>
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/user/settings/about"]}>
          <KeyboardShortcutsProvider>{children}</KeyboardShortcutsProvider>
        </MemoryRouter>
      );
    });

  const press = (init: KeyboardEventInit, target: EventTarget = document.body) => {
    const event = keydown(init);
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };

  const dialog = () => document.querySelector('[role="dialog"]');

  it('opens on "?" and lists the shortcuts and every slash command', () => {
    render();
    expect(dialog()).toBeNull();

    const event = press({ key: "?", shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(dialog()).not.toBeNull();
    expect(document.getElementById(dialog()!.getAttribute("aria-labelledby")!)?.textContent).toBe(
      "Keyboard shortcuts"
    );
    const text = dialog()!.textContent ?? "";
    KEYBOARD_SHORTCUTS.flatMap((s) => s.shortcuts).forEach((shortcut) =>
      expect(text).toContain(shortcut.description)
    );
    expect(text).toContain("Slash commands");
    SLASH_COMMANDS.forEach((command) => {
      expect(text).toContain(`/${command.name}`);
      expect(text).toContain(command.hint);
    });
  });

  it('does not open on "?" while typing in the composer or an input', () => {
    render(
      <>
        <trix-editor id="composer" contenteditable="" />
        <input id="search" />
      </>
    );

    const inComposer = press({ key: "?", shiftKey: true }, document.getElementById("composer")!);
    const inInput = press({ key: "?", shiftKey: true }, document.getElementById("search")!);

    expect(inComposer.defaultPrevented).toBe(false);
    expect(inInput.defaultPrevented).toBe(false);
    expect(dialog()).toBeNull();
  });

  it("opens on Ctrl+/ even in the composer, and Ctrl+/ closes it", () => {
    render(<trix-editor id="composer" contenteditable="" />);

    press({ key: "/", ctrlKey: true }, document.getElementById("composer")!);
    expect(dialog()).not.toBeNull();

    press({ key: "/", ctrlKey: true }, dialog()!);
    expect(dialog()).toBeNull();
  });

  it("closes on Escape", () => {
    render();
    press({ key: "?" });
    expect(dialog()).not.toBeNull();

    press({ key: "Escape" }, dialog()!);
    expect(dialog()).toBeNull();
  });

  it("leaves another open dialog alone", () => {
    render(<div role="dialog" id="other" />);

    const event = press({ key: "?" });

    expect(event.defaultPrevented).toBe(false);
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });

  it("does nothing when signed out", () => {
    mockUser = null;
    render();

    press({ key: "?" });

    expect(dialog()).toBeNull();
  });

  it("shows Cmd on macOS and Ctrl elsewhere", () => {
    setPlatform("MacIntel");
    render();
    press({ key: "?" });
    expect(dialog()!.textContent).toContain("⌘");
    expect(dialog()!.textContent).not.toContain("Ctrl");
    act(() => root.unmount());

    setPlatform("Win32");
    root = createRoot(container);
    render();
    press({ key: "?" });
    expect(dialog()!.textContent).toContain("Ctrl");
    expect(dialog()!.textContent).not.toContain("⌘");
  });

  it("lists the navigation keys, with Cmd+[ ] for back and forward on macOS and Alt+arrows elsewhere", () => {
    const keysOf = () =>
      Object.fromEntries(
        Array.from(dialog()!.querySelectorAll("section[aria-label='General'] dl > div")).map(
          (row) => [row.querySelector("dt")!.textContent, row.querySelector("dd")!.textContent]
        )
      );

    setPlatform("MacIntel");
    render();
    press({ key: "?" });
    expect(keysOf()).toMatchObject({
      "Open Unreads": "⌘+Shift+A",
      "Open Threads": "⌘+Shift+T",
      "Open Your Mentions": "⌘+Shift+M",
      "Open Saved": "⌘+Shift+S",
      "Open Drafts": "⌘+Shift+D",
      "Open or start a direct message": "⌘+Shift+K",
      "Browse channels": "⌘+Shift+L",
      "Set a status": "⌘+Shift+Y",
      "Open People": "⌘+Shift+E",
      "Open Preferences": "⌘+,",
      "Search messages": "⌘+G",
      "Search the open channel or direct message": "⌘+F",
      "New message": "⌘+Nor⌘+⌥+N",
      "Go back": "⌘+[",
      "Go forward": "⌘+]",
    });
    act(() => root.unmount());

    setPlatform("Win32");
    root = createRoot(container);
    render();
    press({ key: "?" });
    expect(keysOf()).toMatchObject({
      "Open Unreads": "Ctrl+Shift+A",
      "Browse channels": "Ctrl+Shift+L",
      "Set a status": "Ctrl+Shift+Y",
      "Open People": "Ctrl+Shift+E",
      "Open Preferences": "Ctrl+,",
      "Search messages": "Ctrl+G",
      "Search the open channel or direct message": "Ctrl+F",
      "New message": "Ctrl+NorCtrl+Alt+N",
      "Go back": "Alt+←",
      "Go forward": "Alt+→",
    });
  });

  it("lists Cmd/Ctrl+Shift+I for the details and Cmd/Ctrl+. for closing the pane", () => {
    const keysOf = () =>
      Object.fromEntries(
        Array.from(dialog()!.querySelectorAll("section[aria-label='General'] dl > div")).map(
          (row) => [row.querySelector("dt")!.textContent, row.querySelector("dd")!.textContent]
        )
      );

    setPlatform("MacIntel");
    render();
    press({ key: "?" });
    expect(keysOf()).toMatchObject({
      "Open or close the channel's or direct message's details": "⌘+Shift+I",
      "Close the thread or details": "⌘+.",
    });
    act(() => root.unmount());

    setPlatform("Win32");
    root = createRoot(container);
    render();
    press({ key: "?" });
    expect(keysOf()).toMatchObject({
      "Open or close the channel's or direct message's details": "Ctrl+Shift+I",
      "Close the thread or details": "Ctrl+.",
    });
  });

  it("lists Cmd/Ctrl+Shift+\\ for reacting to the latest message", () => {
    setPlatform("MacIntel");
    render();
    press({ key: "?" });
    const row = Array.from(
      dialog()!.querySelectorAll("section[aria-label='Composer'] dl > div")
    ).find((r) => r.querySelector("dt")!.textContent!.startsWith("React to the latest message"));
    expect(row?.querySelector("dd")!.textContent).toBe("⌘+Shift+\\");
  });

  it("lists Slack's code block key, U and F (PCORE-970)", () => {
    const keysOf = () =>
      Object.fromEntries(
        Array.from(dialog()!.querySelectorAll("section dl > div")).map((row) => [
          row.querySelector("dt")!.textContent,
          row.querySelector("dd")!.textContent,
        ])
      );

    setPlatform("MacIntel");
    render();
    press({ key: "?" });
    expect(keysOf()).toMatchObject({
      "Code block": "⌘+⌥+Shift+C",
      "Mark unread from the focused message": "MorU",
      "Forward the focused message": "SorF",
    });
    act(() => root.unmount());

    setPlatform("Win32");
    root = createRoot(container);
    render();
    press({ key: "?" });
    expect(keysOf()).toMatchObject({ "Code block": "Ctrl+Alt+Shift+C" });
  });

  it('opens from the "Keyboard shortcuts" button in user settings', () => {
    render(<UserSettingsPage />);
    const button = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent === "Keyboard shortcuts"
    )!;

    act(() => button.click());

    expect(dialog()).not.toBeNull();
  });
});
