/**
 * Esc marks the open channel read, as in Slack, only when nothing else
 * takes Esc: a dialog, menu, autocomplete, the thread panel or a field.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  isMarkChannelReadShortcut,
  useMarkChannelReadShortcut,
} from "../../../app/javascript/react/lib/hooks/useMarkChannelReadShortcut";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Probe = ({
  channelId,
  hasUnread,
  markRead,
}: {
  channelId: number | undefined;
  hasUnread: boolean;
  markRead: (id: number) => void;
}) => {
  useMarkChannelReadShortcut(channelId, hasUnread, markRead);
  return null;
};

describe("isMarkChannelReadShortcut", () => {
  const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

  it("is a plain Esc", () => {
    expect(isMarkChannelReadShortcut(key({ key: "Escape" }))).toBe(true);
    expect(isMarkChannelReadShortcut(key({ key: "Escape", shiftKey: true }))).toBe(false);
    expect(isMarkChannelReadShortcut(key({ key: "Escape", metaKey: true }))).toBe(false);
    expect(isMarkChannelReadShortcut(key({ key: "Escape", ctrlKey: true }))).toBe(false);
    expect(isMarkChannelReadShortcut(key({ key: "Escape", altKey: true }))).toBe(false);
    expect(isMarkChannelReadShortcut(key({ key: "Enter" }))).toBe(false);
  });
});

describe("useMarkChannelReadShortcut", () => {
  let container: HTMLDivElement;
  let root: Root;
  const markRead = jest.fn();

  beforeEach(() => {
    markRead.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  const render = (channelId: number | undefined, hasUnread = true) =>
    act(() =>
      root.render(<Probe channelId={channelId} hasUnread={hasUnread} markRead={markRead} />)
    );

  // Sent from an element so it goes through the capture and bubble phases
  const press = (target: Element = document.body, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
      ...init,
    });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };

  const add = (html: string) => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = html;
    document.body.appendChild(wrapper);
    return wrapper.firstElementChild!;
  };

  it("marks the channel read on Esc", () => {
    render(11);
    const event = press();
    expect(markRead).toHaveBeenCalledWith(11);
    // Nothing else is cancelled: the composer keeps its caret
    expect(event.defaultPrevented).toBe(false);
  });

  it("marks it read from the composer", () => {
    render(11);
    press(add("<trix-editor contenteditable></trix-editor>"));
    expect(markRead).toHaveBeenCalledWith(11);
  });

  it("does nothing on Shift+Esc, which marks everything read", () => {
    render(11);
    press(document.body, { shiftKey: true });
    expect(markRead).not.toHaveBeenCalled();
  });

  it("does nothing while nothing is unread, or off a channel", () => {
    render(11, false);
    press();
    render(undefined, true);
    press();
    expect(markRead).not.toHaveBeenCalled();
  });

  it.each([
    ['<div role="dialog"></div>'],
    ['<div role="alertdialog"></div>'],
    ['<div role="menu"></div>'],
    ['<ul role="listbox"></ul>'],
    ["<div data-thread-panel></div>"],
  ])("leaves Esc to what is open: %s", (html) => {
    render(11);
    add(html);
    press();
    expect(markRead).not.toHaveBeenCalled();
  });

  it("leaves Esc to a menu that closes itself before the key reaches the window", () => {
    render(11);
    const menu = add('<div role="menu"><button>Item</button></div>');
    const item = menu.querySelector("button")!;
    item.addEventListener("keydown", () => menu.remove());
    press(item);
    expect(markRead).not.toHaveBeenCalled();

    // Esc again, with the menu gone
    press();
    expect(markRead).toHaveBeenCalledWith(11);
  });

  it("leaves Esc to a field", () => {
    render(11);
    press(add('<input type="search" value="cats">'));
    press(add("<textarea></textarea>"));
    expect(markRead).not.toHaveBeenCalled();
  });

  it("leaves Esc that something handled (an autocomplete closing)", () => {
    render(11);
    const editor = add("<trix-editor contenteditable></trix-editor>");
    editor.addEventListener("keydown", (event) => event.preventDefault());
    press(editor);
    expect(markRead).not.toHaveBeenCalled();
  });

  it("stops listening when unmounted", () => {
    render(11);
    act(() => root.unmount());
    root = createRoot(container);
    press();
    expect(markRead).not.toHaveBeenCalled();
  });
});
