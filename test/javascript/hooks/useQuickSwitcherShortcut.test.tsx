/**
 * PCORE-190: Ctrl/Cmd+K opens the channel search from anywhere, but leaves
 * open dialogs alone, and a composer with text selected (Trix binds Cmd+K
 * to "link").
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import {
  QUICK_SWITCHER_INPUT_ID,
  useQuickSwitcherShortcut,
} from "../../../app/javascript/react/lib/hooks/useQuickSwitcherShortcut";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SWITCHER = "/organizations/7/channels/new";

let seen: { pathname: string; state: unknown } = { pathname: "", state: null };

const Harness = () => {
  useQuickSwitcherShortcut(SWITCHER);
  const location = useLocation();
  seen = { pathname: location.pathname, state: location.state };
  return null;
};

describe("useQuickSwitcherShortcut", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  const press = (init: KeyboardEventInit, target: EventTarget = document.body) => {
    const event = new KeyboardEvent("keydown", { key: "k", bubbles: true, cancelable: true, ...init });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };

  it("opens the switcher on Cmd+K and remembers where it came from", () => {
    const event = press({ metaKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(seen.pathname).toBe(SWITCHER);
    expect(seen.state).toEqual({ quickSwitcherFrom: "/organizations/7/channels/3" });
  });

  it("opens the switcher on Ctrl+K", () => {
    press({ ctrlKey: true });

    expect(seen.pathname).toBe(SWITCHER);
  });

  it("ignores K without a modifier and Ctrl/Cmd+Shift+K", () => {
    press({});
    press({ metaKey: true, shiftKey: true, key: "K" });

    expect(seen.pathname).toBe("/organizations/7/channels/3");
  });

  it("does nothing while a dialog is open", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);

    const event = press({ metaKey: true });

    expect(event.defaultPrevented).toBe(false);
    expect(seen.pathname).toBe("/organizations/7/channels/3");
  });

  // A composer whose selection runs from `start` to `end`
  const composerText = (start: number, end: number) => {
    const editor = document.createElement("trix-editor");
    Object.assign(editor, { editor: { getSelectedRange: () => [start, end] } });
    const inner = document.createElement("div");
    editor.appendChild(inner);
    document.body.appendChild(editor);
    return { editor, inner };
  };

  it("leaves Cmd+K to Trix in a composer with text selected", () => {
    const { editor, inner } = composerText(0, 5);
    const trixKeydown = jest.fn();
    editor.addEventListener("keydown", trixKeydown);

    const event = press({ metaKey: true }, inner);

    expect(event.defaultPrevented).toBe(false);
    expect(trixKeydown).toHaveBeenCalled();
    expect(seen.pathname).toBe("/organizations/7/channels/3");
  });

  // PCORE-414: the composer has the focus once a channel opens
  it("opens the switcher from a composer with just a caret, before Trix sees it", () => {
    const { editor, inner } = composerText(3, 3);
    const trixKeydown = jest.fn();
    editor.addEventListener("keydown", trixKeydown);

    const event = press({ metaKey: true }, inner);

    expect(event.defaultPrevented).toBe(true);
    expect(trixKeydown).not.toHaveBeenCalled();
    expect(seen.pathname).toBe(SWITCHER);
  });

  it("focuses the search input when the switcher is already showing", () => {
    const input = document.createElement("input");
    input.id = QUICK_SWITCHER_INPUT_ID;
    document.body.appendChild(input);

    press({ ctrlKey: true });

    expect(document.activeElement).toBe(input);
    expect(seen.pathname).toBe("/organizations/7/channels/3");
  });
});
