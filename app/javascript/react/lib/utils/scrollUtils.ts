import { RefObject, useCallback } from "react";

/**
 * Scroll a container to the bottom
 * Uses requestAnimationFrame for smooth scrolling
 */
export function scrollToBottom(
  containerRef: RefObject<HTMLElement | null>
): void {
  if (!containerRef.current) return;

  requestAnimationFrame(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
      // Double RAF for better reliability on some browsers
      requestAnimationFrame(() => {
        if (containerRef.current) {
          containerRef.current.scrollTop = containerRef.current.scrollHeight;
        }
      });
    }
  });
}

/**
 * Scroll a container to the bottom with a delay
 * Useful when content is being added asynchronously
 */
export function scrollToBottomDelayed(
  containerRef: RefObject<HTMLElement | null>,
  delay: number = 100
): void {
  setTimeout(() => {
    scrollToBottom(containerRef);
  }, delay);
}

/**
 * Hook version of scrollToBottom for use in React components
 */
export function useScrollToBottom(
  containerRef: RefObject<HTMLElement | null>
) {
  const scroll = useCallback(() => {
    scrollToBottom(containerRef);
  }, [containerRef]);

  const scrollDelayed = useCallback(
    (delay: number = 100) => {
      scrollToBottomDelayed(containerRef, delay);
    },
    [containerRef]
  );

  return { scroll, scrollDelayed };
}

