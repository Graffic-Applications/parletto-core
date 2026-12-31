import { useEffect } from "react";
import { shouldIgnore } from "./useNavigationShortcuts";
import { sidebarRows } from "./useSidebarStepShortcut";
import { focusMessageRow, messageRows } from "../utils/messageFocus";

/** The parts of the window F6 moves between, in order */
export type FocusSection = "sidebar" | "messages" | "composer" | "pane";

export const FOCUS_SECTIONS: FocusSection[] = [
  "sidebar",
  "messages",
  "composer",
  "pane",
];

// A computer's layout: a phone shows one section at a time
const DESKTOP_QUERY = "(min-width: 768px)";

const THREAD_PANEL_SELECTOR = "[data-thread-panel]";

/** F6 or Shift+F6 with nothing else held: 1 or -1, else null */
export const focusSectionStep = (event: KeyboardEvent): -1 | 1 | null => {
  if (event.key !== "F6" || event.isComposing) return null;
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  return event.shiftKey ? -1 : 1;
};

const outsideThreadPanel = (el: Element) => !el.closest(THREAD_PANEL_SELECTOR);

const sidebarNav = (navLabel: string): HTMLElement | null =>
  Array.from(document.querySelectorAll("nav")).find(
    (nav) => nav.getAttribute("aria-label") === navLabel
  ) ?? null;

// The open conversation's messages, not the thread's replies
const messageLog = (): HTMLElement | null =>
  Array.from(document.querySelectorAll<HTMLElement>('[role="log"]')).find(
    outsideThreadPanel
  ) ?? null;

const composerForm = (): HTMLElement | null =>
  Array.from(document.querySelectorAll<HTMLElement>("form[data-composer]")).find(
    outsideThreadPanel
  ) ?? null;

const threadPanel = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(THREAD_PANEL_SELECTOR);

/** The section holding `el`, or null when it is in none of them */
export const sectionOf = (
  el: Element | null,
  navLabel: string
): FocusSection | null => {
  if (!el) return null;
  const pane = threadPanel();
  if (pane?.contains(el)) return "pane";
  if (sidebarNav(navLabel)?.contains(el)) return "sidebar";
  if (messageLog()?.contains(el)) return "messages";
  if (composerForm()?.contains(el)) return "composer";
  return null;
};

/**
 * Focuses the section and says whether it could: the sidebar's open row (or
 * its first), the newest message, the composer, the thread's reply composer.
 */
export const focusSection = (
  section: FocusSection,
  navLabel: string
): boolean => {
  let target: HTMLElement | null | undefined = null;
  switch (section) {
    case "sidebar": {
      const rows = sidebarRows(navLabel);
      target =
        rows.find((row) => row.getAttribute("aria-current") === "page") ??
        rows[0];
      break;
    }
    case "messages": {
      const log = messageLog();
      const rows = log ? messageRows(log) : [];
      const latest = rows[rows.length - 1];
      if (!log || !latest) return false;
      // Roving focus, so ↑/↓ and Esc work from it as after Shift+Tab
      focusMessageRow(log, latest);
      return document.activeElement === latest;
    }
    case "composer":
      target = composerForm()?.querySelector<HTMLElement>("trix-editor");
      break;
    case "pane":
      target = threadPanel()?.querySelector<HTMLElement>("trix-editor");
      break;
  }
  if (!target) return false;
  target.focus();
  return document.activeElement === target;
};

/**
 * The sections F6 tries after the focused one, in order, wrapping: from
 * outside every section, forward starts at the sidebar and back at the pane.
 */
export const sectionsAfter = (
  current: FocusSection | null,
  step: -1 | 1
): FocusSection[] => {
  const count = FOCUS_SECTIONS.length;
  const start =
    current === null ? (step === 1 ? -1 : count) : FOCUS_SECTIONS.indexOf(current);
  const order: FocusSection[] = [];
  for (let i = 1; i <= count; i++) {
    const index = (((start + step * i) % count) + count) % count;
    if (FOCUS_SECTIONS[index] !== current) order.push(FOCUS_SECTIONS[index]);
  }
  return order;
};

/**
 * F6 moves focus to the next section, Shift+F6 to the previous one, as in
 * Slack: the sidebar named `navLabel`, the messages, the composer and the
 * thread when it is open; one not on the page is skipped. A computer's
 * only, with the navigation keys' guard. Captured, so it works from the
 * composer before Trix.
 */
export const useFocusSectionShortcut = (navLabel: string) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const step = focusSectionStep(event);
      if (!step || !window.matchMedia(DESKTOP_QUERY).matches) return;
      if (shouldIgnore(event)) return;
      event.preventDefault();
      const current = sectionOf(document.activeElement, navLabel);
      for (const section of sectionsAfter(current, step)) {
        if (focusSection(section, navLabel)) return;
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [navLabel]);
};
