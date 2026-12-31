import { useEffect, useRef } from "react";

/** A plain Esc, as in Slack. Shift+Esc is "Mark all as read". */
export const isMarkChannelReadShortcut = (event: KeyboardEvent): boolean =>
  event.key === "Escape" &&
  !event.shiftKey &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey;

// Dialogs, menus, sheets and the "@" list close on Escape; the open thread
// panel does with the focus in it, and is closed before the channel is read
const ESCAPE_TAKERS =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], dialog[open], [data-thread-panel]';

// Escape in a field cancels or clears it (search, a comment being written).
// The composer is a trix-editor, not one of these: Esc there marks read,
// with the caret left where it was, as in Slack.
const isFormField = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest("input, textarea, select");

/** Whether Esc would close or cancel something open, so it isn't ours. */
export const escapeIsTaken = (event: KeyboardEvent): boolean =>
  isFormField(event.target) || !!document.querySelector(ESCAPE_TAKERS);

/**
 * Esc on a channel or DM marks it read, the same as the sidebar row's
 * "Mark as read", while it has unread. Only when Esc would otherwise do
 * nothing: an open dialog, menu, picker, autocomplete or thread panel takes
 * it first (Esc again then marks read), as does a form field.
 */
export const useMarkChannelReadShortcut = (
  channelId: number | undefined,
  hasUnread: boolean,
  markRead: (channelId: number) => void
) => {
  const markReadRef = useRef(markRead);
  markReadRef.current = markRead;

  useEffect(() => {
    if (channelId === undefined || !hasUnread) return;
    // Whether something took Escape when the key went down: by the time it
    // reaches the window, a menu may have closed on it already
    let taken = false;
    const beforeOthers = (event: KeyboardEvent) => {
      if (event.key === "Escape") taken = escapeIsTaken(event);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isMarkChannelReadShortcut(event)) return;
      if (taken || escapeIsTaken(event)) return;
      markReadRef.current(channelId);
    };
    window.addEventListener("keydown", beforeOthers, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", beforeOthers, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [channelId, hasUnread]);
};
