import { inNativeShell } from "./nativeShell";

/**
 * The Android app's back button (mobile/, MainActivity) asks the page first:
 * it calls window.parlettoShellBack(), and only goes back in the web view's
 * history, or leaves the app, when that returns false. Back closes, in
 * order: an open dialog or menu, then whatever registered itself with
 * onShellBack (the thread panel, menus without a dialog or menu role), the
 * newest first.
 */
type Close = () => void;

const closers: Close[] = [];

/** Close this on back while it is registered. Returns the unregister. */
export function onShellBack(close: Close): () => void {
  closers.push(close);
  return () => {
    const index = closers.lastIndexOf(close);
    if (index !== -1) closers.splice(index, 1);
  };
}

// Dialogs and menus with these roles close on Escape
const OVERLAY_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]';

/** Closes the top open thing. False when nothing was open. */
export function handleShellBack(): boolean {
  if (document.querySelector(OVERLAY_SELECTOR)) {
    const target =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : document.body;
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        bubbles: true,
        cancelable: true,
      })
    );
    return true;
  }
  const close = closers[closers.length - 1];
  if (!close) return false;
  close();
  return true;
}

declare global {
  interface Window {
    parlettoShellBack?: () => boolean;
  }
}

/** Only the app calls it; browsers have their own back button. */
export function installShellBack(): void {
  if (inNativeShell()) window.parlettoShellBack = handleShellBack;
}
