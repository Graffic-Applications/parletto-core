import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { TrixEditorElement } from "../types/trix";

/** id of the channel search input, so the shortcut can focus it in place. */
export const QUICK_SWITCHER_INPUT_ID = "quick-switcher-input";

/** Where the switcher was opened from, so Escape can go back there. */
export interface QuickSwitcherState {
  quickSwitcherFrom?: string;
}

/** Cmd+K on macOS, Ctrl+K elsewhere; both are accepted everywhere. */
export const isQuickSwitcherShortcut = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) &&
  !event.shiftKey &&
  !event.altKey &&
  event.key.toLowerCase() === "k";

/** How the shortcut is shown: the kbd text, the label text, aria-keyshortcuts. */
export interface QuickSwitcherShortcutHint {
  kbd: string;
  label: string;
  ariaKeyShortcuts: string;
}

/** Apple platforms show ⌘ where others show Ctrl. */
export const isMacPlatform = (): boolean => {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || "";
  return /mac|iphone|ipad|ipod/i.test(platform);
};

/** Cmd on macOS, Ctrl elsewhere, matching the key each platform expects (PCORE-196). */
export const getQuickSwitcherShortcutHint = (): QuickSwitcherShortcutHint =>
  isMacPlatform()
    ? { kbd: "⌘K", label: "⌘K", ariaKeyShortcuts: "Meta+K" }
    : { kbd: "Ctrl K", label: "Ctrl+K", ariaKeyShortcuts: "Control+K" };

/** The platform is read once per mount. */
export const useQuickSwitcherShortcutHint = (): QuickSwitcherShortcutHint => {
  const [hint] = useState(getQuickSwitcherShortcutHint);
  return hint;
};

/**
 * The shortcut is left alone while a modal dialog is open, and in a
 * composer with text selected, where Trix binds Cmd+K to "link". The
 * composer has the focus once a channel opens (PCORE-414), so with just a
 * caret Cmd+K still opens the switcher.
 */
export const shouldIgnoreQuickSwitcher = (event: KeyboardEvent): boolean => {
  const target = event.target;
  const editor =
    target instanceof Element
      ? target.closest<TrixEditorElement>("trix-editor")
      : null;
  if (editor) {
    const range = editor.editor?.getSelectedRange();
    if (!range || range[0] !== range[1]) return true;
  }
  return !!document.querySelector(
    '[role="dialog"], [role="alertdialog"], dialog[open]'
  );
};

/**
 * Ctrl/Cmd+K anywhere in the app opens the channel search (the sidebar
 * magnifier's page) with its input focused (PCORE-190).
 */
export const useQuickSwitcherShortcut = (switcherPath: string) => {
  const navigate = useNavigate();
  const location = useLocation();
  const here = location.pathname + location.search;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isQuickSwitcherShortcut(event)) return;
      if (shouldIgnoreQuickSwitcher(event)) return;

      event.preventDefault();
      // Before Trix, which would open its link dialog as well
      event.stopPropagation();
      const input = document.getElementById(QUICK_SWITCHER_INPUT_ID);
      if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
        return;
      }
      const state: QuickSwitcherState = { quickSwitcherFrom: here };
      navigate(switcherPath, { state });
    };

    // Captured, so it runs before Trix's own keydown handler in a composer
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [navigate, switcherPath, here]);
};
