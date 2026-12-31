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
