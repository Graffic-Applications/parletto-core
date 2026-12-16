import { useEffect } from "react";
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

const isDialogOpen = (): boolean =>
  !!document.querySelector(
    '[role="dialog"], [role="alertdialog"], dialog[open]'
  );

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
      if (!step || isDialogOpen()) return;
      // A mention or slash command list uses the arrows itself
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("trix-editor[data-autocomplete-active]")
      ) {
        return;
      }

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
