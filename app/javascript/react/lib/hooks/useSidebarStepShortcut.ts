import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";

/** Marks a sidebar row's link, so Alt+Up/Down can find the rows in order. */
export const SIDEBAR_ROW_ATTRIBUTE = "data-sidebar-row";

/** Alt+Up or Alt+Down with nothing else held: -1 or 1, else null. */
export const sidebarStep = (event: KeyboardEvent): -1 | 1 | null => {
  if (!event.altKey || event.shiftKey || event.metaKey || event.ctrlKey) {
    return null;
  }
  if (event.isComposing) return null;
  if (event.key === "ArrowUp") return -1;
  if (event.key === "ArrowDown") return 1;
  return null;
};

/** Alt+Shift+Up or Alt+Shift+Down with nothing else held: -1 or 1, else null. */
export const sidebarUnreadStep = (event: KeyboardEvent): -1 | 1 | null => {
  if (!event.altKey || !event.shiftKey || event.metaKey || event.ctrlKey) {
    return null;
  }
  if (event.isComposing) return null;
  if (event.key === "ArrowUp") return -1;
  if (event.key === "ArrowDown") return 1;
  return null;
};

const isDialogOpen = (): boolean =>
  !!document.querySelector(
    '[role="dialog"], [role="alertdialog"], dialog[open]'
  );

// A dialog is open, or a mention or slash command list uses the arrows itself
const keysTakenElsewhere = (event: KeyboardEvent): boolean => {
  if (isDialogOpen()) return true;
  const target = event.target;
  return (
    target instanceof Element &&
    !!target.closest("trix-editor[data-autocomplete-active]")
  );
};

/**
 * The rows of the sidebar named `navLabel` a step can land on, top to
 * bottom: rows in collapsed sections aren't rendered, and phone-only rows
 * are skipped.
 */
export const sidebarRows = (navLabel: string): HTMLAnchorElement[] => {
  const nav = Array.from(document.querySelectorAll("nav")).find(
    (el) => el.getAttribute("aria-label") === navLabel
  );
  if (!nav) return [];
  return Array.from(
    nav.querySelectorAll<HTMLAnchorElement>(`a[${SIDEBAR_ROW_ATTRIBUTE}]`)
  ).filter((row) => !row.closest("[data-sidebar-mobile-only]"));
};

/**
 * The row Alt+Up/Down goes to from the open one. With none open,
 * Down goes to the first row and Up to the last. It stops at either end.
 */
export const nextSidebarRow = (
  rows: HTMLAnchorElement[],
  step: -1 | 1
): HTMLAnchorElement | undefined => {
  const current = rows.findIndex(
    (row) => row.getAttribute("aria-current") === "page"
  );
  if (current === -1) return step === 1 ? rows[0] : rows[rows.length - 1];
  return rows[current + step];
};

/**
 * Alt+Up/Down opens the row above or below the open one in the sidebar
 * named `navLabel`, as in Slack. It works from the composer too, so it runs
 * before Trix (captured).
 */
export const useSidebarStepShortcut = (navLabel: string) => {
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const step = sidebarStep(event);
      if (!step || keysTakenElsewhere(event)) return;

      const row = nextSidebarRow(sidebarRows(navLabel), step);
      event.preventDefault();
      if (!row) return;
      const href = row.getAttribute("href");
      if (href) navigate(href);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [navigate, navLabel]);
};

/** A channel or DM in sidebar order, and whether Alt+Shift+Up/Down stops on it. */
export interface SidebarUnreadRow {
  id: number;
  path: string;
  unread: boolean;
}

/**
 * Whether Alt+Shift+Up/Down stops on a row: it has unread messages, and a
 * muted one only when they mention the user, as in Slack.
 */
export const stopsOnUnread = (
  muted: boolean | undefined,
  unreadCount: number,
  mentionCount: number
): boolean => unreadCount > 0 && (!muted || mentionCount > 0);

/**
 * The unread row Alt+Shift+Up/Down goes to from the open one, wrapping
 * around the ends, never the open one itself. With none open, Down goes to
 * the first unread row and Up to the last. Undefined when nothing is unread.
 */
export const nextUnreadSidebarRow = (
  rows: SidebarUnreadRow[],
  currentId: string | undefined,
  step: -1 | 1
): SidebarUnreadRow | undefined => {
  const count = rows.length;
  const current = rows.findIndex((row) => String(row.id) === currentId);
  const start = current !== -1 ? current : step === 1 ? -1 : count;
  for (let i = 1; i <= count; i++) {
    const index = (((start + step * i) % count) + count) % count;
    if (index !== current && rows[index].unread) return rows[index];
  }
  return undefined;
};

/**
 * Alt+Shift+Up/Down opens the previous or next channel or DM with unread
 * messages in the sidebar, as in Slack. `rows` are every channel and DM in
 * sidebar order, those in collapsed sections too. Like Alt+Up/Down it works
 * from the composer, so it runs before Trix (captured).
 */
export const useSidebarUnreadStepShortcut = (
  rows: SidebarUnreadRow[],
  currentId: string | undefined
) => {
  const navigate = useNavigate();
  // The newest rows without adding the listener again on every render
  const latest = useRef({ rows, currentId });
  latest.current = { rows, currentId };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const step = sidebarUnreadStep(event);
      if (!step || keysTakenElsewhere(event)) return;

      // Swallowed with nothing unread too: in the composer it would select
      // to the start or end of the paragraph
      event.preventDefault();
      const { rows, currentId } = latest.current;
      const row = nextUnreadSidebarRow(rows, currentId, step);
      if (row) navigate(row.path);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [navigate]);
};
