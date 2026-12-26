/**
 * Keeps the composers above the on-screen keyboard where the browser only
 * shrinks the visual viewport for it: iOS Safari (PCORE-774). Android
 * Chrome resizes the layout instead (interactive-widget=resizes-content in
 * the layout), and both apps resize the whole web view, so there the
 * visual viewport stays the size of the window and this does nothing.
 *
 * Sets --keyboard-inset on <html> to the height the keyboard takes off the
 * bottom of the window. The body and the phone thread panel subtract it, so
 * the composer sits right above the keyboard. The browser's own pan to the
 * focused field is undone, or the header would scroll off the top.
 */

// A smaller gap is browser chrome (the URL bar), not a keyboard
const MIN_KEYBOARD_HEIGHT = 80;

export const KEYBOARD_INSET_PROPERTY = "--keyboard-inset";

export function keyboardInset(
  windowHeight: number,
  viewport: Pick<VisualViewport, "height" | "scale">
): number {
  // Pinch zoom shrinks the visual viewport too
  if (Math.abs(viewport.scale - 1) > 0.01) return 0;
  const inset = Math.round(windowHeight - viewport.height);
  return inset >= MIN_KEYBOARD_HEIGHT ? inset : 0;
}

/** Starts tracking the keyboard. Returns the uninstall. */
export function installKeyboardInset(): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const root = document.documentElement;

  const update = () => {
    const inset = keyboardInset(window.innerHeight, viewport);
    if (inset === 0) {
      root.style.removeProperty(KEYBOARD_INSET_PROPERTY);
      return;
    }
    root.style.setProperty(KEYBOARD_INSET_PROPERTY, `${inset}px`);
    if (viewport.offsetTop > 0 || window.scrollY > 0) window.scrollTo(0, 0);
  };

  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  update();
  return () => {
    viewport.removeEventListener("resize", update);
    viewport.removeEventListener("scroll", update);
    root.style.removeProperty(KEYBOARD_INSET_PROPERTY);
  };
}
