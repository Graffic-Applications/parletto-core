import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { shouldFocusMessagesOnKey } from "../utils/messageFocus";

/**
 * Shift+Tab in the composer inside `containerRef` calls `onFocusMessages`
 * with the editor, which focuses the conversation's newest message and
 * returns whether it did. Only then is the browser's Shift+Tab suppressed.
 */
export function useFocusMessagesShortcut(
  containerRef: RefObject<HTMLElement | null>,
  onFocusMessages: ((editor: HTMLElement) => boolean) | undefined
): void {
  const onFocusMessagesRef = useRef(onFocusMessages);
  onFocusMessagesRef.current = onFocusMessages;

  useEffect(() => {
    const editorEl =
      containerRef.current?.querySelector<HTMLElement>("trix-editor");
    if (!editorEl) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const focusMessages = onFocusMessagesRef.current;
      if (!focusMessages || !shouldFocusMessagesOnKey(event)) return;
      if (focusMessages(editorEl)) event.preventDefault();
    };

    editorEl.addEventListener("keydown", onKeyDown);
    return () => editorEl.removeEventListener("keydown", onKeyDown);
  }, [containerRef]);
}
