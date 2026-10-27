/**
 * PCORE-177: the long-press "Message options" sheet is a labelled modal
 * dialog that takes focus, gives it back on close and closes on Escape,
 * and its reaction buttons have accessible names.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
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

  it("is a modal dialog labelled by its Message options heading", () => {
    render(true);

    const sheet = dialog();
    expect(sheet).not.toBeNull();
    expect(sheet!.getAttribute("aria-modal")).toBe("true");
    const title = document.getElementById(sheet!.getAttribute("aria-labelledby")!);
    expect(title?.textContent?.trim()).toBe("Message options");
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
});
