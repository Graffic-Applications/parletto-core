/**
 * On a phone, the sheet's "Reply in thread" raises the keyboard inside the
 * tap and opens the thread for its reply composer to take the focus; the
 * sheet's close doesn't hand the focus back to the page (PCORE-746).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { claimThreadReplyFocus } from "../../../app/javascript/react/lib/utils/threadReplyFocus";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/utils/browser_detection", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/utils/browser_detection"),
  focusPopsKeyboard: () => true,
}));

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

describe("MessageBottomSheet Reply in thread on a phone", () => {
  let container: HTMLDivElement;
  let root: Root;
  let opener: HTMLButtonElement;

  // Closes the sheet when it says so, as Message does
  const Harness = (props: Partial<React.ComponentProps<typeof MessageBottomSheet>>) => {
    const [isOpen, setIsOpen] = React.useState(true);
    return (
      <MessageBottomSheet
        message={message}
        currentUserId={1}
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        {...props}
      />
    );
  };

  const render = (props: Partial<React.ComponentProps<typeof MessageBottomSheet>> = {}) => {
    act(() => {
      root.render(
        <MemoryRouter>
          <Harness {...props} />
        </MemoryRouter>
      );
    });
  };

  const replyInThread = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
      (b) => b.textContent?.trim() === "Reply in thread"
    )!;

  beforeEach(() => {
    jest.useFakeTimers();
    opener = document.createElement("button");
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
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it("raises the keyboard in the tap, then opens the thread for its composer", () => {
    const onViewThread = jest.fn().mockResolvedValue(undefined);
    render({ onViewThread });

    act(() => replyInThread().click());
    const standIn = document.querySelector("input[data-thread-reply-focus]");
    expect(standIn).not.toBeNull();
    expect(document.activeElement).toBe(standIn);
    expect(onViewThread).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(onViewThread).toHaveBeenCalledWith(12);
    // The sheet has closed without taking the focus back to the page
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(standIn);
    expect(claimThreadReplyFocus(12)).toBe(true);
  });

  it("a reply also sent to the channel hands the focus to its root's thread", () => {
    render({
      message: { ...message, id: 30, thread_root_id: 12 } as Message,
      onViewThread: jest.fn().mockResolvedValue(undefined),
    });

    act(() => replyInThread().click());

    expect(claimThreadReplyFocus(12)).toBe(true);
  });
});
