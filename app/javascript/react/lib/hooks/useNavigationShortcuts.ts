import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { isTypingTarget } from "./useKeyboardShortcutsHelp";
import {
  QUICK_SWITCHER_INPUT_ID,
  QuickSwitcherState,
  isMacPlatform,
} from "./useQuickSwitcherShortcut";
import { STATUS_SETTINGS_PATH } from "../../components/layout/YouSheet";

/** The pages Mod+Shift+letter opens, as Slack's */
export type NavigationPage =
  | "unreads"
  | "threads"
  | "mentions"
  | "saved"
  | "drafts"
  | "directMessage"
  | "browseChannels"
  | "people";

/** Mod+Shift+Y opens "Set a status" with its text focused */
export type StatusShortcutPage = "status";

/** Mod+, opens Preferences, the user's settings */
export const PREFERENCES_PATH = "/user/settings";

/** Router state asking "Set a status" to focus its text */
export interface FocusStatusState {
  focusStatus?: boolean;
}

export type NavigationPaths = Record<NavigationPage, string>;

export type NavigationShortcut =
  | { kind: "page"; page: NavigationPage | StatusShortcutPage | "preferences" }
  | { kind: "history"; delta: -1 | 1 };

const PAGE_KEYS: Record<string, NavigationPage | StatusShortcutPage> = {
  a: "unreads",
  t: "threads",
  m: "mentions",
  s: "saved",
  d: "drafts",
  k: "directMessage",
  l: "browseChannels",
  e: "people",
  y: "status",
};

// The letter typed, or the key's place on layouts that don't type Latin
// letters (event.code is "KeyA" for the A key)
const letterOf = (event: KeyboardEvent): string | null => {
  const key = event.key.toLowerCase();
  if (/^[a-z]$/.test(key)) return key;
  const code = /^Key([A-Z])$/.exec(event.code ?? "");
  return code ? code[1].toLowerCase() : null;
};

/**
 * Which shortcut the keys are, or null. Mod is Cmd on macOS and Ctrl
 * elsewhere, and only that one is held. Back and forward are Cmd+[ and Cmd+]
 * on macOS, where Option+arrows move by word, and Alt+Left/Right elsewhere.
 */
export const navigationShortcut = (
  event: KeyboardEvent,
  isMac: boolean
): NavigationShortcut | null => {
  if (event.isComposing) return null;
  const mod = isMac ? event.metaKey : event.ctrlKey;
  const otherMod = isMac ? event.ctrlKey : event.metaKey;
  if (otherMod) return null;

  if (mod && event.shiftKey && !event.altKey) {
    const letter = letterOf(event);
    const page = letter ? PAGE_KEYS[letter] : undefined;
    return page ? { kind: "page", page } : null;
  }

  if (mod && !event.shiftKey && !event.altKey && event.key === ",") {
    return { kind: "page", page: "preferences" };
  }

  if (isMac) {
    if (!mod || event.shiftKey || event.altKey) return null;
    if (event.key === "[") return { kind: "history", delta: -1 };
    if (event.key === "]") return { kind: "history", delta: 1 };
    return null;
  }

  if (mod || !event.altKey || event.shiftKey) return null;
  if (event.key === "ArrowLeft") return { kind: "history", delta: -1 };
  if (event.key === "ArrowRight") return { kind: "history", delta: 1 };
  return null;
};

/**
 * Whether the tab's history has an app page that way. React Router numbers
 * its entries: one loaded from its URL is entry 0, so back from there would
 * leave the app. Without a number it can't tell, and lets the step happen.
 */
export const canGoInHistory = (delta: -1 | 1): boolean => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  if (typeof idx !== "number") return true;
  return delta === -1 ? idx > 0 : idx < window.history.length - 1;
};

// The composer keeps its chords, as Mod+K and Alt+Up/Down: it has the focus
// whenever a channel is open. Other fields keep their keys.
const isOtherTextField = (target: EventTarget | null): boolean =>
  isTypingTarget(target) &&
  !(target instanceof Element && target.closest("trix-editor"));

const shouldIgnore = (event: KeyboardEvent): boolean =>
  isOtherTextField(event.target) ||
  !!document.getElementById(QUICK_SWITCHER_INPUT_ID) ||
  !!document.querySelector(
    '[role="dialog"], [role="alertdialog"], dialog[open]'
  );

/**
 * Slack's navigation keys: Mod+Shift+A Unreads, T Threads, M Your Mentions,
 * S Saved, D Drafts, K a direct message, L Browse channels, E People, Y Set a
 * status, Mod+, Preferences, and back and forward through the pages visited.
 * Captured, so they work
 * from the composer before Trix.
 */
export const useNavigationShortcuts = (paths: NavigationPaths) => {
  const navigate = useNavigate();
  const location = useLocation();
  const here = location.pathname + location.search;
  const [isMac] = useState(isMacPlatform);
  const {
    unreads,
    threads,
    mentions,
    saved,
    drafts,
    directMessage,
    browseChannels,
    people,
  } = paths;

  useEffect(() => {
    const pagePaths: NavigationPaths = {
      unreads,
      threads,
      mentions,
      saved,
      drafts,
      directMessage,
      browseChannels,
      people,
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const shortcut = navigationShortcut(event, isMac);
      if (!shortcut || shouldIgnore(event)) return;

      // Swallowed even at a history edge, so the browser's own back doesn't
      // leave the app
      event.preventDefault();
      if (shortcut.kind === "history") {
        if (canGoInHistory(shortcut.delta)) navigate(shortcut.delta);
        return;
      }
      const { page } = shortcut;
      if (page === "preferences") {
        navigate(PREFERENCES_PATH);
      } else if (page === "status") {
        const state: FocusStatusState = { focusStatus: true };
        navigate(STATUS_SETTINGS_PATH, { state });
      } else if (page === "browseChannels") {
        // The quick switcher's page, so Escape goes back here as from Mod+K
        const state: QuickSwitcherState = { quickSwitcherFrom: here };
        navigate(pagePaths.browseChannels, { state });
      } else {
        navigate(pagePaths[page]);
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    navigate,
    here,
    isMac,
    unreads,
    threads,
    mentions,
    saved,
    drafts,
    directMessage,
    browseChannels,
    people,
  ]);
};
