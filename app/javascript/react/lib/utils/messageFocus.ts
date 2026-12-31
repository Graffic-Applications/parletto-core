/** A message row: an article with its id. Pending sends, pills and date dividers aren't. */
export const MESSAGE_ROW_SELECTOR = "article[data-message-id]";

/** The row's focus ring, shown only for keyboard focus, as Slack's highlighted message */
export const MESSAGE_ROW_FOCUS_CLASS =
  "focus:outline-none focus-visible:bg-gray-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-parletto-plum";

/**
 * Slack's Shift+Tab in the composer: focus the newest message. Only plain
 * Shift+Tab, and not when an autocomplete list has taken the key.
 */
export function shouldFocusMessagesOnKey(event: KeyboardEvent): boolean {
  if (event.key !== "Tab" || !event.shiftKey) return false;
  if (event.altKey || event.ctrlKey || event.metaKey) return false;
  return !event.isComposing && !event.defaultPrevented;
}

/** The list's rows, oldest first */
export function messageRows(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(MESSAGE_ROW_SELECTOR)
  );
}

/**
 * Roving tabindex: `row` becomes the list's only tabbable row and takes
 * focus, scrolled into view.
 */
export function focusMessageRow(container: HTMLElement, row: HTMLElement): void {
  container
    .querySelectorAll<HTMLElement>(`${MESSAGE_ROW_SELECTOR}[tabindex]`)
    .forEach((other) => {
      if (other !== row) other.removeAttribute("tabindex");
    });
  row.setAttribute("tabindex", "0");
  row.focus({ preventScroll: true });
  row.scrollIntoView?.({ block: "nearest" });
}

/** What a single key does to the keyboard-focused message, as Slack */
export type MessageRowAction =
  | "edit"
  | "react"
  | "thread"
  | "pin"
  | "save"
  | "unread"
  | "forward"
  | "delete";

const ROW_ACTION_KEYS: Record<string, MessageRowAction> = {
  e: "edit",
  r: "react",
  t: "thread",
  p: "pin",
  a: "save",
  m: "unread",
  // Slack's current letters for these two; M and S were its older ones
  u: "unread",
  s: "forward",
  f: "forward",
  delete: "delete",
  backspace: "delete",
};

// Focus is in one of these, or about to leave the row for it
const OPEN_DIALOG_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]';

/**
 * The action for a key on a message row: only when the row itself has
 * focus (not a link or button in it, never a text field), the key is plain
 * and not held down, and no dialog or menu is open.
 */
export function messageRowActionForKey(
  event: KeyboardEvent
): MessageRowAction | null {
  const row = event.target;
  if (!(row instanceof HTMLElement) || !row.matches(MESSAGE_ROW_SELECTOR)) {
    return null;
  }
  if (event.defaultPrevented || event.isComposing || event.repeat) return null;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }
  if (document.querySelector(OPEN_DIALOG_SELECTOR)) return null;
  return ROW_ACTION_KEYS[event.key.toLowerCase()] ?? null;
}

/**
 * After a key on `row` opens a dialog (Edit, Forward, Delete), focus the row again
 * once it closes, unless focus has gone somewhere else meanwhile. A dialog
 * that doesn't open soon (a phone edits in the composer) is not waited for.
 */
export function refocusRowAfterDialog(row: HTMLElement): void {
  let opened = !!document.querySelector(OPEN_DIALOG_SELECTOR);
  const observer = new MutationObserver(() => {
    if (document.querySelector(OPEN_DIALOG_SELECTOR)) {
      opened = true;
      return;
    }
    if (!opened) return;
    observer.disconnect();
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (row.isConnected && (!active || active === document.body)) {
        row.focus({ preventScroll: true });
      }
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => {
    if (!opened) observer.disconnect();
  }, 1000);
}
