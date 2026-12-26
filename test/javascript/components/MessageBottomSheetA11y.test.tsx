/**
 * The long-press "Message options" sheet is a labelled modal
 * dialog that takes focus, gives it back on close and closes on Escape,
 * and its reaction buttons have accessible names.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import {
  BACKDROP_CLICK_GUARD_MS,
  MessageBottomSheet,
} from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { handleShellBack } from "../../../app/javascript/react/lib/utils/shellBack";
import type { Message } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = {
  id: 12,
  content: "<div>Hello</div>",
  user_id: 2,
  channel_id: 3,
  thread_root_id: null,
  created_at: "2026-10-22T10:00:00Z",
  updated_at: "2026-10-22T10:00:00Z",
  reactions: [],
} as unknown as Message;

describe("MessageBottomSheet accessibility", () => {
  let container: HTMLDivElement;
  let root: Root;
  let opener: HTMLButtonElement;

  const render = (isOpen: boolean, onClose = jest.fn()) => {
    act(() => {
      root.render(
        <MemoryRouter>
          <MessageBottomSheet message={message} currentUserId={1} isOpen={isOpen} onClose={onClose} />
        </MemoryRouter>
      );
    });
  };

  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

  beforeEach(() => {
    jest.useFakeTimers();
    opener = document.createElement("button");
    opener.textContent = "Opener";
    document.body.appendChild(opener);
    opener.focus();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    opener.remove();
    jest.useRealTimers();
  });

  it("is a modal dialog labelled as the options for the pressed message", () => {
    render(true);

    const sheet = dialog();
    expect(sheet).not.toBeNull();
    expect(sheet!.getAttribute("aria-modal")).toBe("true");
    const name = sheet!
      .getAttribute("aria-labelledby")!
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent?.trim())
      .join(" ");
    expect(name).toBe("Message options: Unknown User Hello");
  });

  it("names the quick reactions and the more reactions button", () => {
    render(true);

    const labels = Array.from(dialog()!.querySelectorAll("button")).map((b) =>
      b.getAttribute("aria-label")
    );
    expect(labels).toEqual(
      expect.arrayContaining(["React with 👍", "React with ❤️", "React with 😂", "More reactions"])
    );
  });

  it("takes focus on open and gives it back on close", () => {
    render(true);
    expect(document.activeElement).toBe(dialog());

    render(false);
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("closes on Escape", () => {
    const onClose = jest.fn();
    render(true, onClose);

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  const tab = (shiftKey = false) => {
    const event = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      document.activeElement!.dispatchEvent(event);
    });
    return event;
  };

  it("keeps Tab and Shift+Tab inside the sheet", () => {
    render(true);
    const buttons = Array.from(dialog()!.querySelectorAll("button"));
    const first = buttons[0];
    const last = buttons[buttons.length - 1];

    last.focus();
    expect(tab().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    expect(tab(true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it("leaves Tab alone between items in the middle of the sheet", () => {
    render(true);
    const buttons = Array.from(dialog()!.querySelectorAll("button"));
    buttons[1].focus();

    expect(tab().defaultPrevented).toBe(false);
  });

  it("closes on the app's back button", () => {
    const onClose = jest.fn();
    render(true, onClose);

    let handled = false;
    act(() => {
      handled = handleShellBack();
    });
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(handled).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a backdrop tap, but not on the tap that opened it", () => {
    const onClose = jest.fn();
    const now = jest.spyOn(Date, "now");
    now.mockReturnValue(1_000);
    render(true, onClose);
    const backdrop = dialog()!.previousElementSibling as HTMLElement;

    now.mockReturnValue(1_000 + BACKDROP_CLICK_GUARD_MS - 1);
    act(() => backdrop.click());
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(onClose).not.toHaveBeenCalled();

    now.mockReturnValue(1_000 + BACKDROP_CLICK_GUARD_MS);
    act(() => backdrop.click());
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    now.mockRestore();
  });
});
