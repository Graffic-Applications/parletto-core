import { RefObject, useCallback, useEffect, useState } from "react";
import { scrollBehavior } from "../utils/reducedMotion";

// How far from the end a message list still counts as read to the newest, so
// a new message from someone else is scrolled into view. Further up, you are
// reading older ones and stay where you are.
export const NEAR_BOTTOM_PX = 120;

export const isNearBottom = (container: HTMLElement) =>
  container.scrollHeight - container.scrollTop - container.clientHeight <=
  NEAR_BOTTOM_PX;

/**
 * A "New replies ↓" / "New messages ↓" pill for a scrolling list that stays where you are when
 * new items arrive while you are scrolled up to older ones. show() puts it
 * up (it stays down while you are near the bottom: the list follows the new
 * items there); it goes once you scroll back near the bottom, or when
 * jumpToNewest() scrolls you there. isNearBottom is the list's own rule for
 * following new items, so the pill and the following agree.
 */
export const useNewItemsPill = (
  containerRef: RefObject<HTMLElement | null>,
  isNearBottom: (container: HTMLElement) => boolean
) => {
  const [visible, setVisible] = useState(false);

  const show = useCallback(() => {
    const container = containerRef.current;
    if (container && !isNearBottom(container)) setVisible(true);
  }, [containerRef, isNearBottom]);

  const hide = useCallback(() => setVisible(false), []);

  const jumpToNewest = useCallback(() => {
    setVisible(false);
    const container = containerRef.current;
    if (!container) return;
    if (typeof container.scrollTo === "function") {
      container.scrollTo({ top: container.scrollHeight, behavior: scrollBehavior() });
    } else {
      container.scrollTop = container.scrollHeight;
    }
  }, [containerRef]);

  useEffect(() => {
    const container = containerRef.current;
    if (!visible || !container) return;
    const onScroll = () => {
      if (isNearBottom(container)) setVisible(false);
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, [visible, containerRef, isNearBottom]);

  return { visible, show, hide, jumpToNewest };
};
