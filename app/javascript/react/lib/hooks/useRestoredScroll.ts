import { RefObject, useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

// Scroll offsets by history entry, for this tab's session
const positions = new Map<string, number>();

/**
 * Keeps a scrolling list where it was for each history entry, so back from
 * a page opened from it (a thread from the Threads page) lands on the same
 * rows. Restores once, as soon as `ready` (the rows are rendered); a fresh
 * visit starts at the top.
 */
export function useRestoredScroll(
  containerRef: RefObject<HTMLElement | null>,
  ready: boolean
): void {
  const { key } = useLocation();
  const restoredRef = useRef(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !ready || restoredRef.current) return;
    restoredRef.current = true;
    const top = positions.get(key);
    if (top !== undefined) container.scrollTop = top;
  }, [containerRef, ready, key]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const save = () => {
      if (restoredRef.current) positions.set(key, container.scrollTop);
    };
    container.addEventListener("scroll", save, { passive: true });
    return () => container.removeEventListener("scroll", save);
  }, [containerRef, key]);
}
