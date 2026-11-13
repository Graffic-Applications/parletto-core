import { useEffect } from "react";
import type { TrixEditorElement } from "../types/trix";
import { isMobileDevice } from "../utils/browser_detection";

/** Something the user may be typing in */
const EDITABLE =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * Focus belongs elsewhere: a dialog is open, a thread's reply composer is
 * (it focuses itself), or the user is typing in another field.
 */
const focusIsTaken = (form: HTMLElement): boolean => {
  if (
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], dialog[open]'
    )
  ) {
    return true;
  }
  if (document.querySelector('trix-editor[input^="thread_message_content_"]')) {
    return true;
  }
  const active = document.activeElement;
  return (
    !!active &&
    active !== document.body &&
    !form.contains(active) &&
    active.matches(EDITABLE)
  );
};

/**
 * Put the caret in the channel composer when a channel or DM opens, and
 * again when the same composer moves to another channel (PCORE-414), so
 * typing starts right away. Not on phones, where focus pops the keyboard
 * over the messages.
 */
export const useFocusComposerOnOpen = (
  formRef: React.RefObject<HTMLElement | null>,
  channelId: number,
  enabled: boolean
) => {
  useEffect(() => {
    const form = formRef.current;
    const editor = form?.querySelector<TrixEditorElement>("trix-editor");
    if (!enabled || !form || !editor) return;

    let frame = 0;
    const focus = () => {
      // A frame later, so a restored draft is in before the caret goes to
      // its end
      frame = requestAnimationFrame(() => {
        const trix = editor.editor;
        if (!trix || !editor.isConnected) return;
        if (isMobileDevice() || focusIsTaken(form)) return;
        const length = trix.getDocument().getLength?.() ?? 0;
        // The length counts Trix's trailing newline
        const end = Math.max(length - 1, 0);
        // Focus first: setting the range on an unfocused editor leaves the
        // browser's caret at the start
        editor.focus();
        trix.setSelectedRange([end, end]);
      });
    };

    if (editor.editor) {
      focus();
    } else {
      editor.addEventListener("trix-initialize", focus, { once: true });
    }
    return () => {
      cancelAnimationFrame(frame);
      editor.removeEventListener("trix-initialize", focus);
    };
  }, [formRef, channelId, enabled]);
};
