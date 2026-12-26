/**
 * "Reply in thread" on a phone raises the keyboard inside the tap, on a
 * stand-in input, for that thread's reply composer to take over (PCORE-746).
 */
import {
  claimThreadReplyFocus,
  HANDOFF_TIMEOUT_MS,
  holdKeyboardForThreadReply,
} from "../../../app/javascript/react/lib/utils/threadReplyFocus";
import { focusPopsKeyboard } from "../../../app/javascript/react/lib/utils/browser_detection";

jest.mock("../../../app/javascript/react/lib/utils/browser_detection", () => ({
  focusPopsKeyboard: jest.fn(),
}));

const popsKeyboard = focusPopsKeyboard as jest.Mock;
const standIn = () =>
  document.querySelector<HTMLInputElement>("input[data-thread-reply-focus]");

describe("threadReplyFocus", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    popsKeyboard.mockReturnValue(true);
  });

  afterEach(() => {
    // Let go of anything a test left held
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it("focuses a stand-in at once, and the thread's composer claims the focus once", () => {
    holdKeyboardForThreadReply(7);

    expect(document.activeElement).toBe(standIn());
    expect(claimThreadReplyFocus(8)).toBe(false);
    expect(claimThreadReplyFocus(7)).toBe(true);
    expect(claimThreadReplyFocus(7)).toBe(false);
  });

  it("removes the stand-in when the composer takes the focus", () => {
    const composer = document.createElement("div");
    composer.tabIndex = 0;
    document.body.appendChild(composer);
    holdKeyboardForThreadReply(7);
    claimThreadReplyFocus(7);

    composer.focus();

    expect(standIn()).toBeNull();
    expect(document.activeElement).toBe(composer);
    composer.remove();
  });

  it("lets the keyboard go if the thread never opens", () => {
    holdKeyboardForThreadReply(7);

    jest.advanceTimersByTime(HANDOFF_TIMEOUT_MS);

    expect(standIn()).toBeNull();
    expect(document.activeElement).toBe(document.body);
    expect(claimThreadReplyFocus(7)).toBe(false);
  });

  it("keeps one stand-in for the latest tap", () => {
    holdKeyboardForThreadReply(7);
    holdKeyboardForThreadReply(9);

    expect(document.querySelectorAll("input[data-thread-reply-focus]")).toHaveLength(1);
    expect(document.activeElement).toBe(standIn());
    expect(claimThreadReplyFocus(7)).toBe(false);
    expect(claimThreadReplyFocus(9)).toBe(true);
  });

  it("does nothing where focus doesn't pop a keyboard", () => {
    popsKeyboard.mockReturnValue(false);

    holdKeyboardForThreadReply(7);

    expect(standIn()).toBeNull();
    expect(claimThreadReplyFocus(7)).toBe(false);
  });
});
