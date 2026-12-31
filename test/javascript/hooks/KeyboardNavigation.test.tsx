/**
 * The keyboard slice (PCORE-648): Alt+Up/Down steps through the sidebar
 * rows, Escape closes the thread panel with focus back on what opened it,
 * and the composer toolbar's buttons say whether they're on.
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import {
  nextSidebarRow,
  nextUnreadSidebarRow,
  sidebarStep,
  sidebarUnreadStep,
  stopsOnUnread,
  useSidebarStepShortcut,
  useSidebarUnreadStepShortcut,
  type SidebarUnreadRow,
} from "../../../app/javascript/react/lib/hooks/useSidebarStepShortcut";
import { useThreadPanelEscape } from "../../../app/javascript/react/lib/hooks/useThreadPanelEscape";
import { syncToolbarButtonStates } from "../../../app/javascript/react/lib/utils/trixToolbarIcons";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const key = (init: KeyboardEventInit, target: EventTarget = document.body) => {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("sidebarStep", () => {
  it("is Alt+Up or Alt+Down with nothing else held", () => {
    const ev = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
    expect(sidebarStep(ev({ key: "ArrowUp", altKey: true }))).toBe(-1);
    expect(sidebarStep(ev({ key: "ArrowDown", altKey: true }))).toBe(1);
    expect(sidebarStep(ev({ key: "ArrowDown" }))).toBeNull();
    expect(sidebarStep(ev({ key: "ArrowDown", altKey: true, shiftKey: true }))).toBeNull();
    expect(sidebarStep(ev({ key: "ArrowDown", altKey: true, metaKey: true }))).toBeNull();
  });
});

describe("nextSidebarRow", () => {
  const rows = (current: number) =>
    [0, 1, 2].map((i) => {
      const a = document.createElement("a");
      a.href = `/r/${i}`;
      if (i === current) a.setAttribute("aria-current", "page");
      return a;
    });

  it("goes to the row above or below the open one and stops at the ends", () => {
    expect(nextSidebarRow(rows(1), 1)?.getAttribute("href")).toBe("/r/2");
    expect(nextSidebarRow(rows(1), -1)?.getAttribute("href")).toBe("/r/0");
    expect(nextSidebarRow(rows(2), 1)).toBeUndefined();
    expect(nextSidebarRow(rows(0), -1)).toBeUndefined();
  });

  it("starts at the first row going down, the last going up, with none open", () => {
    expect(nextSidebarRow(rows(-1), 1)?.getAttribute("href")).toBe("/r/0");
    expect(nextSidebarRow(rows(-1), -1)?.getAttribute("href")).toBe("/r/2");
  });
});

describe("Alt+Up/Down", () => {
  const Sidebar = () => {
    useSidebarStepShortcut("Channels");
    const { pathname } = useLocation();
    const row = (to: string, extra: Record<string, unknown> = {}) => (
      <li {...extra}>
        <a
          href={to}
          data-sidebar-row
          aria-current={pathname === to ? "page" : undefined}
        >
          {to}
        </a>
      </li>
    );
    return (
      <>
        <nav aria-label="Channels">
          <ul>
            {row("/c/1")}
            {row("/c/phone", { "data-sidebar-mobile-only": true })}
            {row("/c/2")}
          </ul>
        </nav>
        <nav aria-label="Other">
          <a href="/elsewhere" data-sidebar-row>
            elsewhere
          </a>
        </nav>
        <output data-testid="path">{pathname}</output>
      </>
    );
  };

  const render = (path: string) =>
    act(() => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="*" element={<Sidebar />} />
          </Routes>
        </MemoryRouter>
      );
    });
  const path = () => container.querySelector("output")!.textContent;

  it("opens the next row of the named sidebar, skipping phone-only rows", () => {
    render("/c/1");
    const event = key({ key: "ArrowDown", altKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(path()).toBe("/c/2");

    key({ key: "ArrowDown", altKey: true });
    expect(path()).toBe("/c/2");

    key({ key: "ArrowUp", altKey: true });
    expect(path()).toBe("/c/1");
  });

  it("leaves the keys to an open dialog", () => {
    render("/c/1");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);

    const event = key({ key: "ArrowDown", altKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(path()).toBe("/c/1");
  });

  it("leaves the arrows to an open mention list in the composer", () => {
    render("/c/1");
    const editor = document.createElement("trix-editor");
    editor.setAttribute("data-autocomplete-active", "");
    document.body.appendChild(editor);

    key({ key: "ArrowDown", altKey: true }, editor);
    expect(path()).toBe("/c/1");
  });
});

// PCORE-938: Slack's Alt+Shift+Up/Down through the unread rows
describe("sidebarUnreadStep", () => {
  it("is Alt+Shift+Up or Alt+Shift+Down with nothing else held", () => {
    const ev = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
    expect(sidebarUnreadStep(ev({ key: "ArrowUp", altKey: true, shiftKey: true }))).toBe(-1);
    expect(sidebarUnreadStep(ev({ key: "ArrowDown", altKey: true, shiftKey: true }))).toBe(1);
    expect(sidebarUnreadStep(ev({ key: "ArrowDown", altKey: true }))).toBeNull();
    expect(sidebarUnreadStep(ev({ key: "ArrowDown", shiftKey: true }))).toBeNull();
    expect(
      sidebarUnreadStep(ev({ key: "ArrowDown", altKey: true, shiftKey: true, ctrlKey: true }))
    ).toBeNull();
  });
});

describe("stopsOnUnread", () => {
  it("stops on unread rows, muted ones only with a mention", () => {
    expect(stopsOnUnread(false, 3, 0)).toBe(true);
    expect(stopsOnUnread(undefined, 1, 0)).toBe(true);
    expect(stopsOnUnread(false, 0, 0)).toBe(false);
    expect(stopsOnUnread(true, 5, 0)).toBe(false);
    expect(stopsOnUnread(true, 5, 1)).toBe(true);
  });
});

describe("nextUnreadSidebarRow", () => {
  // Rows 1 to 5 in sidebar order, the given ones unread
  const rows = (...unread: number[]): SidebarUnreadRow[] =>
    [1, 2, 3, 4, 5].map((id) => ({ id, path: `/c/${id}`, unread: unread.includes(id) }));

  it("goes to the next or previous unread row in sidebar order", () => {
    expect(nextUnreadSidebarRow(rows(2, 4), "3", 1)?.id).toBe(4);
    expect(nextUnreadSidebarRow(rows(2, 4), "3", -1)?.id).toBe(2);
    expect(nextUnreadSidebarRow(rows(2, 4, 5), "2", 1)?.id).toBe(4);
  });

  it("wraps around the ends", () => {
    expect(nextUnreadSidebarRow(rows(2, 4), "5", 1)?.id).toBe(2);
    expect(nextUnreadSidebarRow(rows(2, 4), "1", -1)?.id).toBe(4);
    expect(nextUnreadSidebarRow(rows(2, 4), "4", 1)?.id).toBe(2);
  });

  it("never stays on the open row", () => {
    expect(nextUnreadSidebarRow(rows(3), "3", 1)).toBeUndefined();
    expect(nextUnreadSidebarRow(rows(3, 4), "3", -1)?.id).toBe(4);
  });

  it("starts at the first unread going down, the last going up, with none open", () => {
    expect(nextUnreadSidebarRow(rows(2, 4), undefined, 1)?.id).toBe(2);
    expect(nextUnreadSidebarRow(rows(2, 4), undefined, -1)?.id).toBe(4);
  });

  it("finds nothing with nothing unread", () => {
    expect(nextUnreadSidebarRow(rows(), "3", 1)).toBeUndefined();
    expect(nextUnreadSidebarRow(rows(), undefined, -1)).toBeUndefined();
    expect(nextUnreadSidebarRow([], undefined, 1)).toBeUndefined();
  });
});

describe("Alt+Shift+Up/Down", () => {
  const Sidebar = ({ rows }: { rows: SidebarUnreadRow[] }) => {
    const { pathname } = useLocation();
    useSidebarUnreadStepShortcut(rows, pathname.match(/\/c\/(\d+)/)?.[1]);
    return <output>{pathname}</output>;
  };
  const render = (path: string, rows: SidebarUnreadRow[]) =>
    act(() => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="*" element={<Sidebar rows={rows} />} />
          </Routes>
        </MemoryRouter>
      );
    });
  const path = () => container.querySelector("output")!.textContent;
  const unreadAt = (...ids: number[]): SidebarUnreadRow[] =>
    [1, 2, 3].map((id) => ({ id, path: `/c/${id}`, unread: ids.includes(id) }));
  const down = (target?: EventTarget) =>
    key({ key: "ArrowDown", altKey: true, shiftKey: true }, target);

  it("opens the unread rows in order, wrapping around", () => {
    render("/c/1", unreadAt(2, 3));
    expect(down().defaultPrevented).toBe(true);
    expect(path()).toBe("/c/2");
    down();
    expect(path()).toBe("/c/3");
    down();
    expect(path()).toBe("/c/2");
    key({ key: "ArrowUp", altKey: true, shiftKey: true });
    expect(path()).toBe("/c/3");
  });

  it("does nothing with nothing unread", () => {
    render("/c/1", unreadAt());
    down();
    expect(path()).toBe("/c/1");
  });

  it("uses the rows of the latest render", () => {
    render("/c/1", unreadAt(2));
    render("/c/1", unreadAt(3));
    down();
    expect(path()).toBe("/c/3");
  });

  it("leaves the keys to an open dialog or mention list", () => {
    render("/c/1", unreadAt(2));
    const editor = document.createElement("trix-editor");
    editor.setAttribute("data-autocomplete-active", "");
    document.body.appendChild(editor);
    expect(down(editor).defaultPrevented).toBe(false);
    expect(path()).toBe("/c/1");

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    expect(down().defaultPrevented).toBe(false);
    expect(path()).toBe("/c/1");
  });

  it("leaves plain Alt+Down to the row below", () => {
    render("/c/1", unreadAt(3));
    key({ key: "ArrowDown", altKey: true });
    expect(path()).toBe("/c/1");
  });
});

describe("Escape in the thread panel", () => {
  const Panel = ({ onClose }: { onClose: () => void }) => {
    const ref = useRef<HTMLDivElement>(null);
    const close = useThreadPanelEscape(ref, onClose);
    return (
      <div ref={ref}>
        <textarea aria-label="Reply" />
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
    );
  };

  let opener: HTMLButtonElement;
  let composer: HTMLElement;
  let onClose: jest.Mock;

  beforeEach(() => {
    composer = document.createElement("trix-editor");
    composer.setAttribute("input", "message_content_3");
    composer.tabIndex = 0;
    opener = document.createElement("button");
    opener.textContent = "Reply in thread";
    document.body.append(composer, opener);
    onClose = jest.fn();
  });

  // Opened from the button, then the reply composer takes the focus
  const open = () => {
    opener.focus();
    act(() => root.render(<Panel onClose={onClose} />));
    container.querySelector("textarea")!.focus();
  };

  it("closes and puts focus back on what opened the thread", () => {
    open();
    const event = key({ key: "Escape" }, document.activeElement!);
    expect(event.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
  });

  it("does the same from the close button", () => {
    open();
    act(() => container.querySelector("button")!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
  });

  it("falls back to the channel composer when the opener is gone", () => {
    open();
    opener.remove();
    key({ key: "Escape" }, document.activeElement!);
    expect(document.activeElement).toBe(composer);
  });

  it("leaves Escape that something else handled, and Shift+Esc", () => {
    open();
    const reply = container.querySelector("textarea")!;
    reply.addEventListener("keydown", (e) => e.preventDefault(), { once: true });
    key({ key: "Escape" }, reply);
    key({ key: "Escape", shiftKey: true }, reply);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves Escape to a dialog open when the key went down", () => {
    open();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    // The dialog closes on the key before it reaches the window
    dialog.addEventListener("keydown", () => dialog.remove());
    key({ key: "Escape" }, dialog);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("doesn't close with the focus outside the panel", () => {
    open();
    composer.focus();
    key({ key: "Escape" }, composer);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("syncToolbarButtonStates", () => {
  const toolbar = () => {
    const el = document.createElement("trix-toolbar");
    el.innerHTML = `
      <button class="trix-button" data-trix-attribute="bold" title="Bold"></button>
      <button class="trix-button" data-trix-attribute="href" title="Link"></button>
      <button class="trix-button" data-trix-action="attachFiles" title="Attach Files"></button>`;
    document.body.appendChild(el);
    return el;
  };
  const flushObserver = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("names every button and follows trix-active with aria-pressed on the formats", async () => {
    const el = toolbar();
    const teardown = syncToolbarButtonStates(el);
    const [bold, link, attach] = Array.from(el.querySelectorAll("button"));

    expect([bold, link, attach].map((b) => b.getAttribute("aria-label"))).toEqual([
      "Bold",
      "Link",
      "Attach Files",
    ]);
    expect(bold.getAttribute("aria-pressed")).toBe("false");
    expect(link.hasAttribute("aria-pressed")).toBe(false);
    expect(attach.hasAttribute("aria-pressed")).toBe(false);

    bold.classList.add("trix-active");
    await flushObserver();
    expect(bold.getAttribute("aria-pressed")).toBe("true");

    teardown();
    bold.classList.remove("trix-active");
    await flushObserver();
    expect(bold.getAttribute("aria-pressed")).toBe("true");
  });
});
