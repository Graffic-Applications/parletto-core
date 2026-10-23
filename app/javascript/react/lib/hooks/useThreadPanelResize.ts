import { useEffect, useLayoutEffect, useState, RefObject } from "react";

const DEFAULT_WIDTH = 480;
const MAX_WIDTH = 1124;
const MIN_WIDTH = 320;
// Narrowest the channel column may get while a thread is open, so its header
// (Pinned button, channel menu) stays visible next to the panel
export const MIN_CHANNEL_WIDTH = 240;
// Floor for the panel when the viewport is too narrow for both at full width
const MIN_FIT_WIDTH = 200;
export const CHANNEL_COLUMN_ID = "channel-column";

/**
 * Width the panel can take without squeezing the channel column below
 * MIN_CHANNEL_WIDTH, given the column's left edge and the viewport width
 */
export function fitPanelWidth(
  desired: number,
  columnLeft: number,
  viewportWidth: number
): number {
  const available = viewportWidth - columnLeft - MIN_CHANNEL_WIDTH;
  return Math.max(MIN_FIT_WIDTH, Math.min(desired, available));
}

export interface UseThreadPanelResizeOptions {
  panelRef: RefObject<HTMLDivElement | null>;
  isMobile: boolean;
}

export interface UseThreadPanelResizeReturn {
  panelWidth: number;
  setPanelWidth: React.Dispatch<React.SetStateAction<number>>;
}

/**
 * Hook to handle thread panel resizing (desktop only)
 */
export function useThreadPanelResize({
  panelRef,
  isMobile,
}: UseThreadPanelResizeOptions): UseThreadPanelResizeReturn {
  const [desiredWidth, setPanelWidth] = useState(DEFAULT_WIDTH);
  const [viewport, setViewport] = useState({
    width: window.innerWidth,
    columnLeft: 0,
  });

  // Measure after mount, when the channel column is in the DOM, and on every
  // resize. Its left edge doesn't move when its right margin changes.
  useLayoutEffect(() => {
    if (isMobile) return;
    const measure = () => {
      const column = document.getElementById(CHANNEL_COLUMN_ID);
      setViewport({
        width: window.innerWidth,
        columnLeft: column ? column.getBoundingClientRect().left : 0,
      });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [isMobile]);

  const panelWidth = fitPanelWidth(
    desiredWidth,
    viewport.columnLeft,
    viewport.width
  );

  // Update panel width styles when panelWidth changes (desktop only)
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || isMobile) return;
    panel.style.width = `${panelWidth}px`;
    panel.style.maxWidth = `${MAX_WIDTH}px`;
    panel.style.overflowX = "hidden";
    panel.style.boxSizing = "border-box";
  }, [panelWidth, panelRef, isMobile]);

  // Shrink the whole channel column (header, messages, composer) so nothing
  // in it sits under the fixed panel (desktop only)
  useEffect(() => {
    if (isMobile) return;
    const column = document.getElementById(CHANNEL_COLUMN_ID);
    if (!column) return;
    column.style.marginRight = `${panelWidth}px`;
    column.style.transition = "margin-right 0.2s ease-out";

    return () => {
      column.style.marginRight = "";
      column.style.transition = "";
    };
  }, [panelWidth, isMobile]);

  // Initialize resizable panel (only once on mount, desktop only)
  useEffect(() => {
    if (isMobile) return;
    const panel = panelRef.current;
    if (!panel) return;
    const handle = panel.querySelector(
      "[data-thread-panel-resizer]"
    ) as HTMLElement;
    if (!handle) return;

    handle.style.pointerEvents = "auto";
    handle.style.userSelect = "none";

    let startX = 0;
    let startWidth = panelWidth;

    const onMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      const delta = startX - e.clientX;
      const newWidth = Math.max(
        MIN_WIDTH,
        Math.min(MAX_WIDTH, startWidth + delta)
      );
      setPanelWidth(newWidth);
    };

    const onMouseUp = () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    const onMouseDown = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      startX = e.clientX;
      // Get current width from the panel element to ensure we have the latest value
      startWidth = panelRef.current ? panelRef.current.offsetWidth : panelWidth;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    };

    handle.addEventListener("mousedown", onMouseDown);

    return () => {
      handle.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      // Reset cursor and user select on cleanup
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [panelRef, isMobile]); // Only run once on mount, skip on mobile

  return { panelWidth, setPanelWidth };
}
