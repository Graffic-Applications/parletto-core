import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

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
 * The shortcut is left alone inside the composer, where Trix binds Cmd+K to
 * "link", and while a modal dialog is open.
 */
export const shouldIgnoreQuickSwitcher = (event: KeyboardEvent): boolean => {
  const target = event.target;
  if (target instanceof Element && target.closest("trix-editor")) return true;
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
      const input = document.getElementById(QUICK_SWITCHER_INPUT_ID);
      if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
        return;
      }
      const state: QuickSwitcherState = { quickSwitcherFrom: here };
      navigate(switcherPath, { state });
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, switcherPath, here]);
};
