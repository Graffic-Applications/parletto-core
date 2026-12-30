import { useEffect, useRef, useState } from "react";

// Every bottom sheet, and the phone's full-screen search
const MODAL_SELECTOR = '[aria-modal="true"], [data-search-overlay]';

const modalOpen = () =>
  typeof document !== "undefined" && !!document.querySelector(MODAL_SELECTOR);

/**
 * Whether a modal dialog is open anywhere on the page: every phone bottom
 * sheet (You, a row's long-press sheet, a message's actions, reactions…)
 * is portaled into the body as an aria-modal dialog, and so is the phone's
 * search overlay. Watched only while `enabled`, e.g. while the phone tab bar
 * could show (PCORE-878).
 */
export function useModalOpen(enabled = true): boolean {
  const [open, setOpen] = useState(() => enabled && modalOpen());
  const openRef = useRef(open);

  useEffect(() => {
    // Every DOM change calls this: only a change of answer re-renders
    const update = (next: boolean) => {
      if (next === openRef.current) return;
      openRef.current = next;
      setOpen(next);
    };
    if (!enabled) {
      update(false);
      return;
    }
    update(modalOpen());
    const observer = new MutationObserver(() => update(modalOpen()));
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-modal"],
    });
    return () => observer.disconnect();
  }, [enabled]);

  return open;
}

// Fields that bring up a phone's keyboard
const isTextEntry = (el: Element | null) =>
  !!el &&
  (el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable) ||
    (el instanceof HTMLInputElement &&
      !["button", "checkbox", "radio", "submit", "reset", "range", "file", "color"].includes(el.type)));

/**
 * Whether a text field has focus, i.e. a phone's keyboard is up, e.g. while
 * typing in the sidebar's search box. Watched only while `enabled`.
 */
export function useTextEntryFocused(enabled = true): boolean {
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setFocused(false);
      return;
    }
    const update = () => setFocused(isTextEntry(document.activeElement));
    update();
    // focusout fires before the next element is focused: read it after
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onFocusOut = () => {
      clearTimeout(timer);
      timer = setTimeout(update, 0);
    };
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [enabled]);

  return focused;
}
