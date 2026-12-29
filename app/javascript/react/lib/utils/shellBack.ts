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

// A phone screen's own back control (the channel header's arrow, a
// document's "All docs"), for the edge swipe to press
export const PHONE_BACK_ATTRIBUTE = "data-phone-back";

const visible = (element: Element) => element.getClientRects().length > 0;

// The innermost back control on screen: the last in the page's order
const phoneBackButton = (): HTMLElement | null => {
  const buttons = Array.from(
    document.querySelectorAll<HTMLElement>(`[${PHONE_BACK_ATTRIBUTE}]`)
  ).filter(visible);
  return buttons[buttons.length - 1] ?? null;
};

/** The open dialog or sheet on top, if any */
export function topOverlay(): HTMLElement | null {
  const overlays = Array.from(
    document.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR)
  ).filter(visible);
  return overlays[overlays.length - 1] ?? null;
}

/**
 * What the phone's edge swipe goes back from (PCORE-867): what the app's
 * back button closes (a dialog or sheet, the thread panel), or else the
 * screen's own back control, which takes a channel back to the sidebar.
 */
export function canGoBack(): boolean {
  return !!topOverlay() || closers.length > 0 || !!phoneBackButton();
}

/** Goes back one level. False when there was nothing to go back from. */
export function goBack(): boolean {
  if (handleShellBack()) return true;
  const button = phoneBackButton();
  if (!button) return false;
  button.click();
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
