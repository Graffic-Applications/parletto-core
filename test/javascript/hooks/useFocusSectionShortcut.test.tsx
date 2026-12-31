/**
 * F6 / Shift+F6 move focus between the sidebar, the messages, the composer
 * and the thread, as Slack (PCORE-959). A computer's only, with the
 * navigation keys' guard.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  focusSectionStep,
  sectionsAfter,
  useFocusSectionShortcut,
} from "../../../app/javascript/react/lib/hooks/useFocusSectionShortcut";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NAV_LABEL = "Channels and direct messages";

const keydown = (init: KeyboardEventInit) =>
  new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

const setDesktop = (desktop: boolean) => {
  (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
    matches: desktop && query === "(min-width: 768px)",
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));
};

const Harness = () => {
  useFocusSectionShortcut(NAV_LABEL);
  return null;
};

// The sections as the app renders them; the thread panel only when asked
const PAGE = (thread: boolean) => `
  <nav aria-label="${NAV_LABEL}">
    <a href="/c/1" data-sidebar-row>general</a>
    <a href="/c/2" data-sidebar-row aria-current="page">random</a>
  </nav>
  <div role="log">
    <article data-message-id="1">one</article>
    <article data-message-id="2">two</article>
  </div>
  <form data-composer><trix-editor id="composer" contenteditable="true" tabindex="-1"></trix-editor></form>
  <input id="other-field" />
  ${
    thread
      ? `<div data-thread-panel>
          <div role="log"><article data-message-id="9">root</article></div>
          <form><trix-editor id="reply" contenteditable="true" tabindex="-1"></trix-editor></form>
        </div>`
      : ""
  }
`;

describe("focusSectionStep", () => {
  it("is F6 forward and Shift+F6 back, with nothing else held", () => {
    expect(focusSectionStep(keydown({ key: "F6" }))).toBe(1);
    expect(focusSectionStep(keydown({ key: "F6", shiftKey: true }))).toBe(-1);
    expect(focusSectionStep(keydown({ key: "F6", ctrlKey: true }))).toBeNull();
    expect(focusSectionStep(keydown({ key: "F6", metaKey: true }))).toBeNull();
    expect(focusSectionStep(keydown({ key: "F6", altKey: true }))).toBeNull();
    expect(focusSectionStep(keydown({ key: "F5" }))).toBeNull();
  });
});

describe("sectionsAfter", () => {
  it("wraps around, leaving out the focused one", () => {
    expect(sectionsAfter("composer", 1)).toEqual(["pane", "sidebar", "messages"]);
    expect(sectionsAfter("sidebar", -1)).toEqual(["pane", "composer", "messages"]);
  });

  it("starts at the sidebar forward, the pane back, from outside them", () => {
    expect(sectionsAfter(null, 1)).toEqual(["sidebar", "messages", "composer", "pane"]);
    expect(sectionsAfter(null, -1)).toEqual(["pane", "composer", "messages", "sidebar"]);
  });
});

describe("useFocusSectionShortcut", () => {
  let container: HTMLDivElement;
  let host: HTMLDivElement;
  let root: Root;

  // The page beside the hook's root, which React owns
  const render = (thread: boolean) => {
    container.innerHTML = PAGE(thread);
    act(() => root.render(<Harness />));
  };

  const press = (init: KeyboardEventInit = {}) => {
    const event = keydown({ key: "F6", ...init });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };

  const focused = () => {
    const el = document.activeElement as HTMLElement | null;
    return el?.id || el?.getAttribute("data-message-id") || el?.textContent;
  };

  beforeEach(() => {
    setDesktop(true);
    container = document.createElement("div");
    host = document.createElement("div");
    document.body.append(container, host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    host.remove();
  });

  it("cycles sidebar → newest message → composer → sidebar without a thread", () => {
    render(false);
    const event = press();
    expect(event.defaultPrevented).toBe(true);
    expect(focused()).toBe("random");
    press();
    expect(focused()).toBe("2");
    expect(document.activeElement?.getAttribute("tabindex")).toBe("0");
    press();
    expect(focused()).toBe("composer");
    press();
    expect(focused()).toBe("random");
    press({ shiftKey: true });
    expect(focused()).toBe("composer");
    press({ shiftKey: true });
    expect(focused()).toBe("2");
  });

  it("goes to the thread's reply box after the composer when a thread is open", () => {
    render(true);
    press();
    expect(focused()).toBe("random");
    press();
    expect(focused()).toBe("2");
    press();
    expect(focused()).toBe("composer");
    press();
    expect(focused()).toBe("reply");
    press();
    expect(focused()).toBe("random");
    press({ shiftKey: true });
    expect(focused()).toBe("reply");
    press({ shiftKey: true });
    expect(focused()).toBe("composer");
  });

  it("falls back to the first sidebar row when none is open", () => {
    render(false);
    document.querySelector('[aria-current="page"]')!.removeAttribute("aria-current");
    press();
    expect(focused()).toBe("general");
  });

  it("skips the messages when there are none", () => {
    render(false);
    document.querySelectorAll("article").forEach((row) => row.remove());
    press();
    press();
    expect(focused()).toBe("composer");
  });

  it("does nothing on a phone", () => {
    setDesktop(false);
    render(false);
    const event = press();
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves other text fields and open dialogs alone", () => {
    render(false);
    const field = document.getElementById("other-field") as HTMLInputElement;
    field.focus();
    expect(press().defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(field);

    field.blur();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    expect(press().defaultPrevented).toBe(false);
    dialog.remove();
  });
});
