import { useEffect } from "react";

/** How the help was asked for: "?" on its own, or Ctrl/Cmd+/ */
export type ShortcutsHelpKey = "question" | "mod-slash";

/** "?" with no Ctrl, Cmd or Alt (Shift is how most layouts type it), or Ctrl/Cmd+/ */
export const shortcutsHelpKey = (
  event: KeyboardEvent
): ShortcutsHelpKey | null => {
  if (event.isComposing || event.altKey) return null;
  if (event.metaKey || event.ctrlKey) {
    return event.key === "/" ? "mod-slash" : null;
  }
  return event.key === "?" ? "question" : null;
};

/** Text fields, selects and the composer (Trix is contenteditable) */
export const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return !!target.closest(
    'input, textarea, select, trix-editor, [contenteditable]:not([contenteditable="false"])'
  );
};

const isDialogOpen = (): boolean =>
  !!document.querySelector(
    '[role="dialog"], [role="alertdialog"], dialog[open]'
  );

/**
 * "?" outside a text field, or Ctrl/Cmd+/ anywhere, opens the keyboard
 * shortcuts dialog (PCORE-226). Ctrl/Cmd+/ closes it again; another open
 * dialog keeps its keys.
 */
export const useKeyboardShortcutsHelp = (
  enabled: boolean,
  isOpen: boolean,
  setOpen: (open: boolean) => void
) => {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const key = shortcutsHelpKey(event);
      if (!key) return;

      if (isOpen) {
        if (key === "mod-slash") {
          event.preventDefault();
          setOpen(false);
        }
        return;
      }
      if (isDialogOpen()) return;
      if (key === "question" && isTypingTarget(event.target)) return;

      event.preventDefault();
      setOpen(true);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, isOpen, setOpen]);
};
