/**
 * Slack's navigation keys (PCORE-929): Mod+Shift+A/T/M/S/D/K open the
 * sidebar's pages, and Cmd+[ ] on macOS or Alt+Left/Right elsewhere go back
 * and forward. Mod must be the platform's own and nothing else held; dialogs,
 * text fields other than the composer, and the quick switcher keep their keys.
 * Mod+G opens the message search, Mod+F scoped to the open conversation
 * (PCORE-943).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import {
  canGoInHistory,
  navigationShortcut,
  NavigationPaths,
  paneShortcut,
  useNavigationShortcuts,
  usePaneShortcuts,
} from "../../../app/javascript/react/lib/hooks/useNavigationShortcuts";
import { QUICK_SWITCHER_INPUT_ID } from "../../../app/javascript/react/lib/hooks/useQuickSwitcherShortcut";
import {
  OPEN_MESSAGE_SEARCH_EVENT,
  OpenMessageSearchDetail,
} from "../../../app/javascript/react/lib/utils/messageSearchFilters";

// Every navigate() the hook makes, still carried out by the router
const mockNavigateCalls = jest.fn();
jest.mock("react-router-dom", () => {
  const actual = jest.requireActual("react-router-dom");
  const { useCallback } = jest.requireActual("react");
  return {
    ...actual,
    useNavigate: () => {
      const navigate = actual.useNavigate();
      return useCallback(
        (...args: unknown[]) => {
          mockNavigateCalls(...args);
          return navigate(...args);
        },
        [navigate]
      );
    },
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const keydown = (init: KeyboardEventInit) =>
  new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

const setPlatform = (platform: string) =>
  Object.defineProperty(window.navigator, "platform", { value: platform, configurable: true });

const PATHS: NavigationPaths = {
  unreads: "/organizations/7/unreads",
  threads: "/organizations/7/threads",
  mentions: "/organizations/7/mentions",
  saved: "/organizations/7/saved",
  drafts: "/organizations/7/drafts",
  directMessage: "/organizations/7/dms/new",
  browseChannels: "/organizations/7/channels/new",
  people: "/organizations/7/people",
};

describe("navigationShortcut", () => {
  it("maps Cmd+Shift+letter on macOS and Ctrl+Shift+letter elsewhere", () => {
    const letters = {
      A: "unreads",
      T: "threads",
      M: "mentions",
      S: "saved",
      D: "drafts",
      K: "directMessage",
      L: "browseChannels",
      E: "people",
      Y: "status",
    };
    Object.entries(letters).forEach(([key, page]) => {
      expect(navigationShortcut(keydown({ key, metaKey: true, shiftKey: true }), true)).toEqual({ kind: "page", page });
      expect(navigationShortcut(keydown({ key, ctrlKey: true, shiftKey: true }), false)).toEqual({ kind: "page", page });
    });
  });

  it("goes by the key's place on layouts that don't type Latin letters", () => {
    expect(
      navigationShortcut(keydown({ key: "Ф", code: "KeyA", ctrlKey: true, shiftKey: true }), false)
    ).toEqual({ kind: "page", page: "unreads" });
    expect(
      navigationShortcut(keydown({ key: "Н", code: "KeyY", metaKey: true, shiftKey: true }), true)
    ).toEqual({ kind: "page", page: "status" });
    expect(
      navigationShortcut(keydown({ key: "Д", code: "KeyL", ctrlKey: true, shiftKey: true }), false)
    ).toEqual({ kind: "page", page: "browseChannels" });
  });

  // PCORE-951
  it("maps Cmd+, on macOS and Ctrl+, elsewhere to Preferences", () => {
    const preferences = { kind: "page", page: "preferences" };
    expect(navigationShortcut(keydown({ key: ",", metaKey: true }), true)).toEqual(preferences);
    expect(navigationShortcut(keydown({ key: ",", ctrlKey: true }), false)).toEqual(preferences);
    expect(navigationShortcut(keydown({ key: ",", ctrlKey: true }), true)).toBeNull();
    expect(navigationShortcut(keydown({ key: ",", metaKey: true, altKey: true }), true)).toBeNull();
    expect(navigationShortcut(keydown({ key: "<", ctrlKey: true, shiftKey: true }), false)).toBeNull();
    expect(navigationShortcut(keydown({ key: "," }), false)).toBeNull();
  });

  it("needs the modifiers exactly", () => {
    const none = [
      { key: "A", ctrlKey: true, shiftKey: true }, // Ctrl on macOS
      { key: "A", metaKey: true, ctrlKey: true, shiftKey: true },
      { key: "A", metaKey: true, shiftKey: true, altKey: true },
      { key: "a", metaKey: true }, // no Shift
      { key: "A", shiftKey: true }, // no Mod
      { key: "X", metaKey: true, shiftKey: true }, // the composer's strikethrough
      { key: "A", metaKey: true, shiftKey: true, isComposing: true },
    ];
    none.forEach((init) => expect([init, navigationShortcut(keydown(init), true)]).toEqual([init, null]));
    expect(navigationShortcut(keydown({ key: "A", metaKey: true, shiftKey: true }), false)).toBeNull();
  });

  // PCORE-949
  it("is Mod+N or Mod+Alt+N for New message", () => {
    const newMessage = { kind: "page", page: "newMessage" };
    expect(navigationShortcut(keydown({ key: "n", code: "KeyN", metaKey: true }), true)).toEqual(newMessage);
    expect(navigationShortcut(keydown({ key: "n", code: "KeyN", ctrlKey: true }), false)).toEqual(newMessage);
    // Option turns N into a dead key on a Mac
    expect(navigationShortcut(keydown({ key: "Dead", code: "KeyN", metaKey: true, altKey: true }), true)).toEqual(newMessage);
    expect(navigationShortcut(keydown({ key: "n", code: "KeyN", ctrlKey: true, altKey: true }), false)).toEqual(newMessage);
    expect(navigationShortcut(keydown({ key: "т", code: "KeyN", ctrlKey: true }), false)).toEqual(newMessage);

    const none: [KeyboardEventInit, boolean][] = [
      [{ key: "n", code: "KeyN", ctrlKey: true }, true], // Ctrl on macOS
      [{ key: "n", code: "KeyN", metaKey: true }, false],
      [{ key: "N", code: "KeyN", metaKey: true, shiftKey: true }, true],
      [{ key: "n", code: "KeyN", metaKey: true, ctrlKey: true }, true],
      [{ key: "n", code: "KeyN" }, false],
      // AltGr+N types ń on a Polish keyboard
      [{ key: "ń", code: "KeyN", ctrlKey: true, altKey: true }, false],
    ];
    none.forEach(([init, mac]) => expect([init, navigationShortcut(keydown(init), mac)]).toEqual([init, null]));
  });

  it("is Cmd+[ and Cmd+] on macOS, not Option+arrows", () => {
    expect(navigationShortcut(keydown({ key: "[", metaKey: true }), true)).toEqual({ kind: "history", delta: -1 });
    expect(navigationShortcut(keydown({ key: "]", metaKey: true }), true)).toEqual({ kind: "history", delta: 1 });
    expect(navigationShortcut(keydown({ key: "ArrowLeft", altKey: true }), true)).toBeNull();
    expect(navigationShortcut(keydown({ key: "[", metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(navigationShortcut(keydown({ key: "[", ctrlKey: true }), true)).toBeNull();
  });

  it("is Alt+Left and Alt+Right elsewhere, not Ctrl+[", () => {
    expect(navigationShortcut(keydown({ key: "ArrowLeft", altKey: true }), false)).toEqual({ kind: "history", delta: -1 });
    expect(navigationShortcut(keydown({ key: "ArrowRight", altKey: true }), false)).toEqual({ kind: "history", delta: 1 });
    expect(navigationShortcut(keydown({ key: "[", ctrlKey: true }), false)).toBeNull();
    expect(navigationShortcut(keydown({ key: "ArrowLeft", altKey: true, shiftKey: true }), false)).toBeNull();
    expect(navigationShortcut(keydown({ key: "ArrowLeft", altKey: true, ctrlKey: true }), false)).toBeNull();
    expect(navigationShortcut(keydown({ key: "ArrowUp", altKey: true }), false)).toBeNull();
  });

  it("reads Mod+G as the search and Mod+F as the search in the conversation", () => {
    expect(navigationShortcut(keydown({ key: "g", metaKey: true }), true)).toEqual({ kind: "search", scoped: false });
    expect(navigationShortcut(keydown({ key: "f", metaKey: true }), true)).toEqual({ kind: "search", scoped: true });
    expect(navigationShortcut(keydown({ key: "g", ctrlKey: true }), false)).toEqual({ kind: "search", scoped: false });
    expect(navigationShortcut(keydown({ key: "f", ctrlKey: true }), false)).toEqual({ kind: "search", scoped: true });
    // Shift+Mod+G is find-previous, and Ctrl on macOS isn't Mod
    expect(navigationShortcut(keydown({ key: "G", metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(navigationShortcut(keydown({ key: "f", metaKey: true, altKey: true }), true)).toBeNull();
    expect(navigationShortcut(keydown({ key: "f", ctrlKey: true }), true)).toBeNull();
    expect(navigationShortcut(keydown({ key: "g" }), false)).toBeNull();
  });
});

describe("canGoInHistory", () => {
  const originalState = window.history.state;
  afterEach(() => window.history.replaceState(originalState, ""));

  it("can't go back from React Router's first entry, or forward from the last", () => {
    window.history.replaceState({ idx: 0 }, "");
    expect(canGoInHistory(-1)).toBe(false);

    window.history.replaceState({ idx: window.history.length - 1 }, "");
    expect(canGoInHistory(1)).toBe(false);
    if (window.history.length > 1) expect(canGoInHistory(-1)).toBe(true);

    window.history.pushState({ idx: window.history.length }, "");
    window.history.replaceState({ idx: 0 }, "");
    expect(canGoInHistory(1)).toBe(true);
  });

  it("lets the step happen when there is no entry number", () => {
    window.history.replaceState(null, "");
    expect(canGoInHistory(-1)).toBe(true);
    expect(canGoInHistory(1)).toBe(true);
  });
});

describe("useNavigationShortcuts", () => {
  let container: HTMLDivElement;
  let root: Root;
  let pathname = "";
  const originalPlatform = window.navigator.platform;
  const originalState = window.history.state;

  let scope: string | null = null;
  const Harness = () => {
    useNavigationShortcuts(PATHS, () => scope);
    pathname = useLocation().pathname;
    return null;
  };

  const render = () => {
    mockNavigateCalls.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
          <Routes>
            <Route path="*" element={<Harness />} />
          </Routes>
        </MemoryRouter>
      );
    });
  };

  afterEach(() => {
    act(() => root.unmount());
    scope = null;
    document.body.innerHTML = "";
    setPlatform(originalPlatform);
    window.history.replaceState(originalState, "");
  });

  const press = (init: KeyboardEventInit, target: EventTarget = document.body) => {
    const event = keydown(init);
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };

  it("opens each page with Ctrl+Shift+letter off macOS", () => {
    setPlatform("Win32");
    render();
    const letters: [string, string][] = [
      ["A", PATHS.unreads],
      ["T", PATHS.threads],
      ["M", PATHS.mentions],
      ["S", PATHS.saved],
      ["D", PATHS.drafts],
      ["K", PATHS.directMessage],
    ];
    letters.forEach(([key, path]) => {
      const event = press({ key, ctrlKey: true, shiftKey: true });
      expect(event.defaultPrevented).toBe(true);
      expect(pathname).toBe(path);
    });
  });

  // PCORE-940
  it("opens Set a status with Mod+Shift+Y, asking it to focus the text", () => {
    setPlatform("MacIntel");
    render();

    const event = press({ key: "y", code: "KeyY", metaKey: true, shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(mockNavigateCalls).toHaveBeenCalledWith("/user/settings/about#status", {
      state: { focusStatus: true },
    });
    expect(pathname).toBe("/user/settings/about");
  });

  it("opens the channel browser with Mod+Shift+L, remembering where Escape goes back to", () => {
    setPlatform("Win32");
    render();

    const event = press({ key: "L", code: "KeyL", ctrlKey: true, shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(mockNavigateCalls).toHaveBeenCalledWith(PATHS.browseChannels, {
      state: { quickSwitcherFrom: "/organizations/7/channels/3" },
    });
    expect(pathname).toBe(PATHS.browseChannels);
  });

  it("works for Y and L from the composer, and leaves them in other fields and dialogs", () => {
    setPlatform("Win32");
    render();
    const composer = document.createElement("trix-editor");
    composer.setAttribute("contenteditable", "");
    const input = document.createElement("input");
    document.body.append(composer, input);

    expect(press({ key: "Y", ctrlKey: true, shiftKey: true }, input).defaultPrevented).toBe(false);
    const holder = document.createElement("div");
    holder.innerHTML = '<div role="dialog"></div>';
    document.body.appendChild(holder);
    expect(press({ key: "L", ctrlKey: true, shiftKey: true }, composer).defaultPrevented).toBe(false);
    holder.remove();
    expect(pathname).toBe("/organizations/7/channels/3");

    press({ key: "L", ctrlKey: true, shiftKey: true }, composer);
    expect(pathname).toBe(PATHS.browseChannels);
  });

  // PCORE-951
  it("opens Preferences with Mod+, and People with Mod+Shift+E from the composer, not in other fields or dialogs", () => {
    setPlatform("MacIntel");
    render();
    const composer = document.createElement("trix-editor");
    composer.setAttribute("contenteditable", "");
    const input = document.createElement("input");
    document.body.append(composer, input);

    expect(press({ key: ",", metaKey: true }, input).defaultPrevented).toBe(false);
    expect(press({ key: "e", metaKey: true, shiftKey: true }, input).defaultPrevented).toBe(false);
    const holder = document.createElement("div");
    holder.innerHTML = '<div role="dialog"></div>';
    document.body.appendChild(holder);
    expect(press({ key: ",", metaKey: true }, composer).defaultPrevented).toBe(false);
    expect(press({ key: "e", metaKey: true, shiftKey: true }, composer).defaultPrevented).toBe(false);
    holder.remove();
    expect(pathname).toBe("/organizations/7/channels/3");

    expect(press({ key: ",", metaKey: true }, composer).defaultPrevented).toBe(true);
    expect(pathname).toBe("/user/settings");
    expect(press({ key: "e", code: "KeyE", metaKey: true, shiftKey: true }, composer).defaultPrevented).toBe(true);
    expect(pathname).toBe(PATHS.people);
  });

  // PCORE-949
  it("opens New message with Mod+N from any field, but not in a dialog", () => {
    setPlatform("Win32");
    render();
    const input = document.createElement("input");
    document.body.appendChild(input);
    const holder = document.createElement("div");
    holder.innerHTML = '<div role="dialog"></div>';
    document.body.appendChild(holder);

    expect(press({ key: "n", code: "KeyN", ctrlKey: true }, input).defaultPrevented).toBe(false);
    expect(pathname).toBe("/organizations/7/channels/3");
    holder.remove();

    const event = press({ key: "n", code: "KeyN", ctrlKey: true }, input);
    expect(event.defaultPrevented).toBe(true);
    expect(mockNavigateCalls).toHaveBeenCalledWith(PATHS.directMessage, {
      state: { newMessage: true },
    });
    expect(pathname).toBe(PATHS.directMessage);
  });

  it("opens New message with Cmd+Option+N on macOS", () => {
    setPlatform("MacIntel");
    render();

    const event = press({ key: "Dead", code: "KeyN", metaKey: true, altKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(pathname).toBe(PATHS.directMessage);
  });

  it("uses Cmd on macOS and leaves Ctrl alone there", () => {
    setPlatform("MacIntel");
    render();

    const ctrl = press({ key: "A", ctrlKey: true, shiftKey: true });
    expect(ctrl.defaultPrevented).toBe(false);
    expect(pathname).toBe("/organizations/7/channels/3");

    press({ key: "T", metaKey: true, shiftKey: true });
    expect(pathname).toBe(PATHS.threads);
  });

  it("works from the composer, captured before Trix", () => {
    setPlatform("Win32");
    render();
    const composer = document.createElement("trix-editor");
    composer.setAttribute("contenteditable", "");
    document.body.appendChild(composer);
    const trixSaw = jest.fn((event: Event) => event.defaultPrevented);
    composer.addEventListener("keydown", trixSaw);

    press({ key: "A", ctrlKey: true, shiftKey: true }, composer);

    expect(pathname).toBe(PATHS.unreads);
    expect(trixSaw).toHaveReturnedWith(true);
  });

  it("leaves other text fields, open dialogs and the quick switcher alone", () => {
    setPlatform("Win32");
    render();
    const input = document.createElement("input");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(input, editable);

    [input, editable].forEach((target) => {
      const event = press({ key: "A", ctrlKey: true, shiftKey: true }, target);
      expect(event.defaultPrevented).toBe(false);
    });
    expect(pathname).toBe("/organizations/7/channels/3");

    ['<div role="dialog"></div>', '<div role="alertdialog"></div>', "<dialog open></dialog>"].forEach(
      (html) => {
        const holder = document.createElement("div");
        holder.innerHTML = html;
        document.body.appendChild(holder);
        expect(press({ key: "A", ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
        holder.remove();
      }
    );

    const switcher = document.createElement("input");
    switcher.id = QUICK_SWITCHER_INPUT_ID;
    document.body.appendChild(switcher);
    expect(press({ key: "A", ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(pathname).toBe("/organizations/7/channels/3");
  });

  describe("search", () => {
    const searches: string[] = [];
    const onOpen = (event: Event) =>
      searches.push((event as CustomEvent<OpenMessageSearchDetail>).detail.query);
    beforeEach(() => {
      searches.length = 0;
      window.addEventListener(OPEN_MESSAGE_SEARCH_EVENT, onOpen);
    });
    afterEach(() => window.removeEventListener(OPEN_MESSAGE_SEARCH_EVENT, onOpen));

    it("opens the search with Mod+G, also from the composer, instead of find-next", () => {
      setPlatform("MacIntel");
      render();
      scope = "in:#general ";
      expect(press({ key: "g", metaKey: true }).defaultPrevented).toBe(true);

      const composer = document.createElement("trix-editor");
      composer.setAttribute("contenteditable", "");
      document.body.appendChild(composer);
      expect(press({ key: "g", metaKey: true }, composer).defaultPrevented).toBe(true);

      expect(searches).toEqual(["", ""]);
      expect(pathname).toBe("/organizations/7/channels/3");
    });

    it("opens it scoped to the open conversation with Mod+F", () => {
      setPlatform("Win32");
      render();
      scope = "in:#general ";
      expect(press({ key: "f", ctrlKey: true }).defaultPrevented).toBe(true);
      // A group DM has no in: filter: the plain search
      scope = "";
      expect(press({ key: "f", ctrlKey: true }).defaultPrevented).toBe(true);
      expect(searches).toEqual(["in:#general ", ""]);
    });

    it("leaves Mod+F to the browser's find with no conversation open", () => {
      setPlatform("Win32");
      render();
      expect(press({ key: "f", ctrlKey: true }).defaultPrevented).toBe(false);
      expect(searches).toEqual([]);
    });

    it("leaves other text fields and open dialogs alone", () => {
      setPlatform("Win32");
      render();
      scope = "in:#general ";
      const input = document.createElement("input");
      document.body.appendChild(input);
      expect(press({ key: "g", ctrlKey: true }, input).defaultPrevented).toBe(false);
      expect(press({ key: "f", ctrlKey: true }, input).defaultPrevented).toBe(false);
      input.remove();

      const holder = document.createElement("div");
      holder.innerHTML = '<div role="dialog"></div>';
      document.body.appendChild(holder);
      expect(press({ key: "g", ctrlKey: true }).defaultPrevented).toBe(false);
      expect(press({ key: "f", ctrlKey: true }).defaultPrevented).toBe(false);
      expect(searches).toEqual([]);
    });
  });

  it("goes back and forward with navigate(-1) and navigate(1)", () => {
    setPlatform("Win32");
    render();
    window.history.replaceState({ idx: 1 }, "");
    window.history.pushState({ idx: 2 }, "");
    window.history.replaceState({ idx: 1 }, "");

    press({ key: "ArrowLeft", altKey: true });
    expect(mockNavigateCalls).toHaveBeenCalledWith(-1);

    press({ key: "ArrowRight", altKey: true });
    expect(mockNavigateCalls).toHaveBeenCalledWith(1);
  });

  it("swallows back at the first entry without navigating", () => {
    setPlatform("MacIntel");
    render();
    window.history.replaceState({ idx: 0 }, "");

    const event = press({ key: "[", metaKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(mockNavigateCalls).not.toHaveBeenCalled();
  });
});

describe("paneShortcut (PCORE-944)", () => {
  it("is Mod+Shift+I for the details and Mod+. for closing the pane", () => {
    expect(paneShortcut(keydown({ key: "I", metaKey: true, shiftKey: true }), true)).toBe("toggleDetails");
    expect(paneShortcut(keydown({ key: "I", ctrlKey: true, shiftKey: true }), false)).toBe("toggleDetails");
    expect(paneShortcut(keydown({ key: "Ш", code: "KeyI", ctrlKey: true, shiftKey: true }), false)).toBe("toggleDetails");
    expect(paneShortcut(keydown({ key: ".", metaKey: true }), true)).toBe("closePane");
    expect(paneShortcut(keydown({ key: ".", ctrlKey: true }), false)).toBe("closePane");
    expect(paneShortcut(keydown({ key: "ю", code: "Period", ctrlKey: true }), false)).toBe("closePane");
  });

  it("needs the modifiers exactly", () => {
    const none = [
      { key: "I", ctrlKey: true, shiftKey: true }, // Ctrl on macOS
      { key: "i", metaKey: true }, // the composer's italic
      { key: "I", metaKey: true, shiftKey: true, altKey: true }, // Option: Chrome's DevTools
      { key: ".", metaKey: true, shiftKey: true },
      { key: ".", metaKey: true, altKey: true },
      { key: "." },
      { key: "I", metaKey: true, shiftKey: true, isComposing: true },
    ];
    none.forEach((init) => expect([init, paneShortcut(keydown(init), true)]).toEqual([init, null]));
    expect(paneShortcut(keydown({ key: ".", metaKey: true }), false)).toBeNull();
  });
});

describe("usePaneShortcuts", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalPlatform = window.navigator.platform;
  const DETAILS = '[data-testid="channel-details"]';

  const render = (
    handlers: Parameters<typeof usePaneShortcuts>[0],
    allowedDialog?: string
  ) => {
    const Harness = () => {
      usePaneShortcuts(handlers, allowedDialog);
      return null;
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Harness />));
  };

  beforeEach(() => setPlatform("Win32"));
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
    setPlatform(originalPlatform);
  });

  const press = (init: KeyboardEventInit, target: EventTarget = document.body) => {
    const event = keydown(init);
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };

  it("runs the handler and swallows the key, from the composer before Trix", () => {
    const toggleDetails = jest.fn();
    const closePane = jest.fn();
    render({ toggleDetails, closePane });
    const composer = document.createElement("trix-editor");
    composer.setAttribute("contenteditable", "");
    document.body.appendChild(composer);
    const trixSaw = jest.fn((event: Event) => event.defaultPrevented);
    composer.addEventListener("keydown", trixSaw);

    press({ key: "I", ctrlKey: true, shiftKey: true }, composer);
    press({ key: ".", ctrlKey: true }, composer);

    expect(toggleDetails).toHaveBeenCalledTimes(1);
    expect(closePane).toHaveBeenCalledTimes(1);
    expect(trixSaw.mock.results.map((r) => r.value)).toEqual([true, true]);
  });

  it("passes on a key it has no handler for", () => {
    render({ toggleDetails: jest.fn() });
    expect(press({ key: ".", ctrlKey: true }).defaultPrevented).toBe(false);
  });

  it("leaves other text fields, other dialogs and the quick switcher alone", () => {
    const toggleDetails = jest.fn();
    render({ toggleDetails }, DETAILS);

    const input = document.createElement("input");
    document.body.appendChild(input);
    expect(press({ key: "I", ctrlKey: true, shiftKey: true }, input).defaultPrevented).toBe(false);
    input.remove();

    const other = document.createElement("div");
    other.setAttribute("role", "dialog");
    document.body.appendChild(other);
    expect(press({ key: "I", ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    other.remove();

    const switcher = document.createElement("input");
    switcher.id = QUICK_SWITCHER_INPUT_ID;
    document.body.appendChild(switcher);
    expect(press({ key: "I", ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    switcher.remove();

    expect(toggleDetails).not.toHaveBeenCalled();
  });

  it("still works with the allowed dialog open, the one it closes", () => {
    const toggleDetails = jest.fn();
    render({ toggleDetails }, DETAILS);
    const details = document.createElement("div");
    details.setAttribute("role", "dialog");
    details.dataset.testid = "channel-details";
    const button = document.createElement("button");
    details.appendChild(button);
    document.body.appendChild(details);

    expect(press({ key: "I", ctrlKey: true, shiftKey: true }, button).defaultPrevented).toBe(true);
    expect(toggleDetails).toHaveBeenCalledTimes(1);

    // Another dialog over it, as a confirm, keeps the keys
    const confirm = document.createElement("div");
    confirm.setAttribute("role", "alertdialog");
    document.body.appendChild(confirm);
    expect(press({ key: "I", ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(toggleDetails).toHaveBeenCalledTimes(1);
  });

  it("uses the handlers of the latest render", () => {
    const first = jest.fn();
    const second = jest.fn();
    render({ closePane: first });
    act(() => {
      const Harness = () => {
        usePaneShortcuts({ closePane: second });
        return null;
      };
      root.render(<Harness />);
    });
    press({ key: ".", ctrlKey: true });
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
