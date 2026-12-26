import { focusPopsKeyboard } from "./browser_detection";

/**
 * "Reply in thread" from the phone's long-press sheet opens the thread with
 * its reply composer focused and the keyboard up, as Slack does (PCORE-746).
 * The thread only mounts after the sheet's close animation and the thread
 * fetch, and iOS raises the keyboard only for a focus() inside the tap, so
 * the tap focuses a hidden stand-in input right away and the thread's reply
 * composer takes the focus over from it when it mounts. Moving the focus
 * from one text field to another keeps the keyboard up.
 *
 * Opening a thread any other way (its "N replies" link, a push, a URL)
 * leaves the composer unfocused, so reading doesn't pop the keyboard.
 */

// Long enough for a slow thread fetch; past it the keyboard goes down
export const HANDOFF_TIMEOUT_MS = 10000;

let pendingRootId: number | null = null;
let standIn: HTMLInputElement | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

const release = () => {
  pendingRootId = null;
  if (timer) clearTimeout(timer);
  timer = null;
  const input = standIn;
  standIn = null;
  if (input) {
    input.blur();
    input.remove();
  }
};

/**
 * Call synchronously in the tap that opens the thread to reply in it. Only
 * where focus pops a keyboard: elsewhere the composer focuses itself anyway.
 */
export function holdKeyboardForThreadReply(rootMessageId: number): void {
  if (!focusPopsKeyboard()) return;
  release();
  const input = document.createElement("input");
  input.type = "text";
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");
  input.dataset.threadReplyFocus = "";
  // In view (iOS scrolls a focused field into view) but invisible, and
  // 16px so iOS doesn't zoom in on it
  input.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0;pointer-events:none;";
  // Gone as soon as anything else takes the focus
  input.addEventListener("blur", () => {
    if (standIn === input) release();
    else input.remove();
  });
  document.body.appendChild(input);
  input.focus({ preventScroll: true });
  standIn = input;
  pendingRootId = rootMessageId;
  timer = setTimeout(release, HANDOFF_TIMEOUT_MS);
}

/**
 * Whether this thread's reply composer was opened to reply in it, and so
 * should take the focus. Answers true once per tap.
 */
export function claimThreadReplyFocus(rootMessageId: number): boolean {
  if (pendingRootId === null || pendingRootId !== rootMessageId) return false;
  pendingRootId = null;
  return true;
}
