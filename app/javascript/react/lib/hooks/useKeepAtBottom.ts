import { RefObject, useEffect } from "react";

// How far from the end a list still counts as scrolled to the bottom
export const AT_BOTTOM_PX = 8;

/**
 * Keeps a scrolling message list at the bottom when it gets shorter while it
 * was at the bottom, as when the on-screen keyboard opens and the viewport
 * shrinks. Its scrollTop stays where it was, so without this the newest
 * messages slide under the composer. A list scrolled up is left alone.
 * mounted re-attaches the observer when the list's element is rendered.
 */
export const useKeepAtBottom = (
  containerRef: RefObject<HTMLElement | null>,
  mounted: boolean = true
) => {
  useEffect(() => {
    const container = containerRef.current;
    if (!mounted || !container || typeof ResizeObserver === "undefined") {
      return;
    }
    const isAtBottom = () =>
      container.scrollHeight - container.scrollTop - container.clientHeight <=
      AT_BOTTOM_PX;
    let wasAtBottom = isAtBottom();
    let height = container.clientHeight;

    const onScroll = () => {
      wasAtBottom = isAtBottom();
    };
    const observer = new ResizeObserver(() => {
      const newHeight = container.clientHeight;
      if (newHeight < height && wasAtBottom) {
        container.scrollTop = container.scrollHeight;
      }
      height = newHeight;
      wasAtBottom = isAtBottom();
    });

    container.addEventListener("scroll", onScroll, { passive: true });
    observer.observe(container);
    return () => {
      container.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [containerRef, mounted]);
};
