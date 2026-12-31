import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { isTypingTarget } from "./useKeyboardShortcutsHelp";
import { openMessageSearch } from "../utils/messageSearchFilters";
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

/** Mod+N opens New message, a blank one with "To:" focused */
export type NewMessageShortcutPage = "newMessage";

/** Router state asking New message to start blank with "To:" focused */
export interface NewMessageState {
  newMessage?: boolean;
}

/** Router state asking "Set a status" to focus its text */
export interface FocusStatusState {
  focusStatus?: boolean;
}

export type NavigationPaths = Record<NavigationPage, string>;

export type NavigationShortcut =
  | {
      kind: "page";
      page:
        | NavigationPage
        | StatusShortcutPage
        | NewMessageShortcutPage
        | "preferences";
    }
  | { kind: "history"; delta: -1 | 1 }
  // Mod+G the message search, Mod+F the same in the open conversation
  | { kind: "search"; scoped: boolean };

/**
 * What Mod+F starts the search with in the open channel or DM (`in:#general `,
 * or "" for a group DM), or null when none is open.
 */
export type SearchScope = () => string | null;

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

  // Mod+N, as Slack's. Browsers keep it for a new window in a tab, so
  // Mod+Alt+N too; off macOS the key must type "n", as Ctrl+Alt is AltGr
  // there and AltGr+N types a letter on some layouts (ń in Polish).
  if (
    mod &&
    !event.shiftKey &&
    letterOf(event) === "n" &&
    (!event.altKey || isMac || event.key.toLowerCase() === "n")
  ) {
    return { kind: "page", page: "newMessage" };
  }

  if (mod && !event.shiftKey && !event.altKey) {
    const letter = letterOf(event);
    if (letter === "g") return { kind: "search", scoped: false };
    if (letter === "f") return { kind: "search", scoped: true };
    if (event.key === ",") return { kind: "page", page: "preferences" };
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

const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"], dialog[open]';

// A dialog matching allowedDialog doesn't count as one open
const isDialogOpen = (allowedDialog?: string): boolean =>
  !!document.getElementById(QUICK_SWITCHER_INPUT_ID) ||
  Array.from(document.querySelectorAll(DIALOG_SELECTOR)).some(
    (dialog) => !(allowedDialog && dialog.closest(allowedDialog))
  );

/**
 * The global keys' guard: they work from the composer, but not in other text
 * fields or with a dialog open, other than one matching allowedDialog.
 */
export const shouldIgnore = (
  event: KeyboardEvent,
  allowedDialog?: string
): boolean => isOtherTextField(event.target) || isDialogOpen(allowedDialog);

// Mod+N works from any field, as in Slack: no field has a use for it
const ignoresShortcut = (
  event: KeyboardEvent,
  shortcut: NavigationShortcut
): boolean =>
  shortcut.kind === "page" && shortcut.page === "newMessage"
    ? isDialogOpen()
    : shouldIgnore(event);

/**
 * Slack's navigation keys: Mod+Shift+A Unreads, T Threads, M Your Mentions,
 * S Saved, D Drafts, K a direct message, L Browse channels, E People, Y Set a
 * status, Mod+, Preferences, Mod+N (or Mod+Alt+N) New message, and back and
 * forward through the pages visited. Mod+G opens the message search, and
 * Mod+F the same scoped to the open channel or DM; with none open Mod+F stays
 * the browser's find. Captured, so they work from the composer before Trix.
 */
export const useNavigationShortcuts = (
  paths: NavigationPaths,
  searchScope: SearchScope = () => null
) => {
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
  // Read at the key press, so a new function each render is no new listener
  const searchScopeRef = useRef(searchScope);
  searchScopeRef.current = searchScope;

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
      if (!shortcut || ignoresShortcut(event, shortcut)) return;
      if (shortcut.kind === "search") {
        const scope = shortcut.scoped ? searchScopeRef.current() : "";
        if (scope === null) return;
        // Not the browser's find-next or find-in-page
        event.preventDefault();
        openMessageSearch(scope);
        return;
      }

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
      } else if (page === "newMessage") {
        const state: NewMessageState = { newMessage: true };
        navigate(pagePaths.directMessage, { state });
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

/** Slack's keys for the conversation's details and the right-hand pane */
export type PaneShortcut = "toggleDetails" | "closePane";

/** Mod+Shift+I toggles the details, Mod+. closes the thread or details */
export const paneShortcut = (
  event: KeyboardEvent,
  isMac: boolean
): PaneShortcut | null => {
  if (event.isComposing || event.altKey) return null;
  const mod = isMac ? event.metaKey : event.ctrlKey;
  const otherMod = isMac ? event.ctrlKey : event.metaKey;
  if (!mod || otherMod) return null;
  if (event.shiftKey) return letterOf(event) === "i" ? "toggleDetails" : null;
  return event.key === "." || event.code === "Period" ? "closePane" : null;
};

/**
 * Runs the handler given for Mod+Shift+I or Mod+. and swallows the key; one
 * left out is passed on. The guard is the navigation keys': they work from
 * the composer, but not in other text fields or with a dialog open, other
 * than allowedDialog, the one these keys close.
 */
export const usePaneShortcuts = (
  handlers: Partial<Record<PaneShortcut, () => void>>,
  allowedDialog?: string
) => {
  const [isMac] = useState(isMacPlatform);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const shortcut = paneShortcut(event, isMac);
      const handler = shortcut && handlersRef.current[shortcut];
      if (!handler || shouldIgnore(event, allowedDialog)) return;
      event.preventDefault();
      handler();
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isMac, allowedDialog]);
};
