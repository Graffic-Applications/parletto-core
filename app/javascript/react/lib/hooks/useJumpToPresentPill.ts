import { RefObject, useCallback, useEffect, useState } from "react";

// How many screens above the newest message count as deep in history
export const JUMP_TO_PRESENT_SCREENS = 2;

export const isFarFromBottom = (container: HTMLElement) =>
  container.scrollHeight - container.scrollTop - container.clientHeight >
  JUMP_TO_PRESENT_SCREENS * container.clientHeight;

/**
 * The "Jump to present ↓" pill, as in Slack (PCORE-914): up while a message
 * list is away from the present, that is the newest page isn't loaded
 * (after a message link or "Jump to date": hasNewer) or you are more than
 * two screens above the newest message. "New messages ↓" also lands at the
 * bottom, so it wins while it is up. The pill loads the newest page when it
 * isn't loaded (loadNewest, the "Most recent" path), and otherwise scrolls
 * to the bottom.
 */
export const useJumpToPresentPill = (
  containerRef: RefObject<HTMLElement | null>,
  {
    listMounted,
    hasNewer,
    newItemsPillVisible,
    loadNewest,
  }: {
    listMounted: boolean;
    hasNewer: boolean;
    newItemsPillVisible: boolean;
    loadNewest: () => void;
  },
) => {
  const [far, setFar] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!listMounted || !container) {
      setFar(false);
      return;
    }
    const onScroll = () => setFar(isFarFromBottom(container));
    onScroll();
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, [containerRef, listMounted]);

  const jumpToPresent = useCallback(() => {
    setFar(false);
    if (hasNewer) {
      loadNewest();
      return;
    }
    // At once rather than smoothly: it is screens away, and the pill would
    // come back on the way down
    const container = containerRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [containerRef, hasNewer, loadNewest]);

  return {
    visible: listMounted && (hasNewer || far) && !newItemsPillVisible,
    jumpToPresent,
  };
};
