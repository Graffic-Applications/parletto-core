import { RefObject, useCallback, useEffect, useState } from "react";
import { scrollBehavior } from "../utils/reducedMotion";
import { useNewItemsPill } from "./useNewItemsPill";

// Where the divider goes when the pill scrolls to it: just below the top,
// as when the list opens on it
export const UNREAD_DIVIDER_OFFSET_PX = 8;

// The same, under the date divider that floats at the top (PCORE-926)
export const unreadDividerOffset = (container: HTMLElement) =>
  UNREAD_DIVIDER_OFFSET_PX +
  (container.querySelector<HTMLElement>("[data-date-divider]")?.offsetHeight ?? 0);

const DIVIDER_SELECTOR = "[data-unread-divider]";

type DividerPlace = "above" | "inView" | "below";

const dividerPlace = (container: HTMLElement, divider: HTMLElement): DividerPlace => {
  const view = container.getBoundingClientRect();
  const rect = divider.getBoundingClientRect();
  if (rect.bottom <= view.top) return "above";
  if (rect.top >= view.bottom) return "below";
  return "inView";
};

/**
 * The "↑ N new messages" pill, as in Slack: up while the "New messages"
 * divider is above the view because you scrolled down past it, and gone
 * for good once you are back at it (by scrolling or by the pill) or the
 * divider is dropped. The list opens on the divider, so seeing it there
 * doesn't count: only coming back to it after it went above does.
 * dividerId is the message the divider is before, null without one; a new
 * one (Mark unread) puts the pill back in play.
 */
export const useUnreadJumpPill = (
  containerRef: RefObject<HTMLElement | null>,
  dividerId: number | null,
  listMounted: boolean
) => {
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setVisible(false);
    setDismissed(false);
  }, [dividerId]);

  useEffect(() => {
    const container = containerRef.current;
    if (!listMounted || dividerId === null || dismissed || !container) return;
    let wasAbove = false;
    const onScroll = () => {
      const divider = container.querySelector<HTMLElement>(DIVIDER_SELECTOR);
      if (!divider) return;
      const place = dividerPlace(container, divider);
      if (place === "above") {
        wasAbove = true;
        setVisible(true);
      } else if (place === "inView" && wasAbove) {
        setVisible(false);
        setDismissed(true);
      } else {
        setVisible(false);
      }
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, [containerRef, dividerId, dismissed, listMounted]);

  const jumpToDivider = useCallback(() => {
    setVisible(false);
    setDismissed(true);
    const container = containerRef.current;
    const divider = container?.querySelector<HTMLElement>(DIVIDER_SELECTOR);
    if (!container || !divider) return;
    const top =
      container.scrollTop +
      divider.getBoundingClientRect().top -
      container.getBoundingClientRect().top -
      unreadDividerOffset(container);
    if (typeof container.scrollTo === "function") {
      container.scrollTo({ top, behavior: scrollBehavior() });
    } else {
      container.scrollTop = top;
    }
  }, [containerRef]);

  return { visible: visible && !dismissed && dividerId !== null, jumpToDivider };
};

export const unreadJumpPillLabel = (count: number | null) => {
  if (count === null) return "New messages";
  if (count > 99) return "99+ new messages";
  return count === 1 ? "1 new message" : `${count} new messages`;
};

/**
 * A message list's two pills, which never show at once: "↑ N new messages"
 * (useUnreadJumpPill) while the unread divider is above the view, and
 * "New messages ↓" (useNewItemsPill) for newer ones arriving below once the
 * divider has been seen. The down pill keeps its state meanwhile, so it
 * takes over when the up pill goes.
 */
export const useMessageListPills = (
  containerRef: RefObject<HTMLElement | null>,
  isNearBottom: (container: HTMLElement) => boolean,
  dividerId: number | null,
  listMounted: boolean
) => {
  const up = useUnreadJumpPill(containerRef, dividerId, listMounted);
  const down = useNewItemsPill(containerRef, isNearBottom);
  return { up, down: { ...down, visible: down.visible && !up.visible } };
};
