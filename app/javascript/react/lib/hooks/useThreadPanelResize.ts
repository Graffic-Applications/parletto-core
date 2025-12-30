import { useEffect, useState, RefObject } from "react";

const DEFAULT_WIDTH = 480;
const MAX_WIDTH = 1124;
const MIN_WIDTH = 320;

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
  const [panelWidth, setPanelWidth] = useState(DEFAULT_WIDTH);

  // Update panel width styles when panelWidth changes (desktop only)
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || isMobile) return;
    panel.style.width = `${panelWidth}px`;
    panel.style.maxWidth = `${MAX_WIDTH}px`;
    panel.style.minWidth = `${MIN_WIDTH}px`;
    panel.style.overflowX = "hidden";
    panel.style.boxSizing = "border-box";
  }, [panelWidth, panelRef, isMobile]);

  // Adjust main messages area margin when panel width changes (desktop only)
  useEffect(() => {
    if (isMobile) return;
    const messages = document.getElementById("messages");
    if (messages) {
      messages.style.marginRight = `${panelWidth}px`;
      messages.style.transition = "margin-right 0.2s ease-out";
    }

    return () => {
      const messages = document.getElementById("messages");
      if (messages) {
        messages.style.marginRight = "";
        messages.style.transition = "";
      }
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

