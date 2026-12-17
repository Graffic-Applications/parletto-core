import { useCallback, useEffect, useRef, useState } from "react";
import { isMobileDevice } from "../utils/browser_detection";

const isDialogOpen = (): boolean =>
  !!document.querySelector(
    '[role="dialog"], [role="alertdialog"], dialog[open]'
  );

/**
 * Escape closes the thread panel, and closing it from the keyboard or its
 * close button puts focus back where it was when the thread opened: the
 * Reply in thread button or replies link, or the channel composer if
 * that's gone. Returns the close to use for the close button.
 *
 * Escape is left to whatever else is open: a dialog, a menu or popover
 * (they mark it handled), the mention list. It only closes the panel with
 * the focus in the panel, or on nothing.
 */
export const useThreadPanelEscape = (
  panelRef: React.RefObject<HTMLElement | null>,
  onClose: () => void
): (() => void) => {
  // Read while rendering, before the reply form focuses itself
  const [opener] = useState(() => document.activeElement);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const closeAndReturnFocus = useCallback(() => {
    onCloseRef.current();
    const panel = panelRef.current;
    if (
      opener instanceof HTMLElement &&
      opener !== document.body &&
      opener.isConnected &&
      !panel?.contains(opener)
    ) {
      opener.focus();
      return;
    }
    // On phones focus pops the keyboard, so it isn't moved there
    if (isMobileDevice()) return;
    document
      .querySelector<HTMLElement>('trix-editor[input^="message_content_"]')
      ?.focus();
  }, [opener, panelRef]);

  useEffect(() => {
    // Whether a dialog was open when the key went down: by the time it
    // reaches the window, the dialog may have closed on it already
    let dialogWasOpen = false;
    const beforeOthers = (event: KeyboardEvent) => {
      if (event.key === "Escape") dialogWasOpen = isDialogOpen();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      if (dialogWasOpen || isDialogOpen()) return;
      const active = document.activeElement;
      const focusInPanel =
        !active ||
        active === document.body ||
        !!panelRef.current?.contains(active);
      if (!focusInPanel) return;
      event.preventDefault();
      closeAndReturnFocus();
    };
    window.addEventListener("keydown", beforeOthers, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", beforeOthers, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [panelRef, closeAndReturnFocus]);

  return closeAndReturnFocus;
};
