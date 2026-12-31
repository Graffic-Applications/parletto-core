import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";
import {
  focusMessageRow,
  MESSAGE_ROW_SELECTOR,
  messageRows,
} from "../utils/messageFocus";

interface MessageRovingFocusOptions {
  /** The conversation's composer, for Esc and Tab when focus didn't come from it */
  getComposer: () => HTMLElement | null;
  /** ↑ or Home onto the first loaded row: load older ones (the thread's button) */
  onReachStart?: () => void;
  // Changes when the list is rendered again, so the keys are listened to on it
  listKey?: unknown;
}

/**
 * Keyboard focus on the messages in `containerRef`, as Slack: ↑ and ↓ move
 * to the older or newer message, Home and End to the first and last loaded
 * one, and Esc or Tab go back to the composer. One row at a time is
 * tabbable. Returns `focusLatest`, for Shift+Tab in the composer: it
 * focuses the newest row, remembering the editor for Esc, and says whether
 * there was one.
 */
export function useMessageRovingFocus(
  containerRef: RefObject<HTMLElement | null>,
  { getComposer, onReachStart, listKey }: MessageRovingFocusOptions
): (returnFocusTo: HTMLElement | null) => boolean {
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const getComposerRef = useRef(getComposer);
  getComposerRef.current = getComposer;
  const onReachStartRef = useRef(onReachStart);
  onReachStartRef.current = onReachStart;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const row = event.target;
      // Keys on a link or button inside the row are its own
      if (!(row instanceof HTMLElement) || !row.matches(MESSAGE_ROW_SELECTOR)) {
        return;
      }
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      if (event.key === "Escape" || (event.key === "Tab" && !event.shiftKey)) {
        const remembered = returnFocusRef.current;
        const composer = remembered?.isConnected
          ? remembered
          : getComposerRef.current();
        if (!composer) return;
        // Before the thread panel's Escape, which would close it
        event.preventDefault();
        composer.focus();
        return;
      }
      if (event.shiftKey) return;
      const rows = messageRows(container);
      const index = rows.indexOf(row);
      if (index < 0) return;
      let next: number;
      switch (event.key) {
        case "ArrowUp":
          next = Math.max(index - 1, 0);
          break;
        case "ArrowDown":
          next = Math.min(index + 1, rows.length - 1);
          break;
        case "Home":
          next = 0;
          break;
        case "End":
          next = rows.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      focusMessageRow(container, rows[next]);
      if (next === 0 && (event.key === "ArrowUp" || event.key === "Home")) {
        // The channel's sentinel above the first row loads older messages
        // once it is in view; the thread has a button for them
        if (index === 0) container.scrollTop = 0;
        onReachStartRef.current?.();
      }
    };

    container.addEventListener("keydown", onKeyDown);
    return () => container.removeEventListener("keydown", onKeyDown);
  }, [containerRef, listKey]);

  return useCallback(
    (returnFocusTo: HTMLElement | null) => {
      const container = containerRef.current;
      if (!container) return false;
      const rows = messageRows(container);
      const latest = rows[rows.length - 1];
      if (!latest) return false;
      returnFocusRef.current = returnFocusTo;
      focusMessageRow(container, latest);
      return true;
    },
    [containerRef]
  );
}
