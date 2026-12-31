import { RefObject, useEffect } from "react";
import { isNearBottom } from "./useNewItemsPill";

/**
 * Where you were in a channel or DM, so switching back to it puts you there
 * again, as in Slack (PCORE-923): the message at the top of the list and how
 * far it was from the top. Kept for this tab's session only: a reload or a
 * new tab opens every channel as usual.
 */
export interface ChannelView {
  // The first message row reaching into view from the top
  anchorId: number;
  // Its top less the list's top, in pixels (negative when cut off above)
  offset: number;
  // Within the list's near-bottom threshold of the newest message: such a
  // view opens at the bottom as usual
  atBottom: boolean;
}

const views = new Map<number, ChannelView>();

export const saveChannelView = (channelId: number, view: ChannelView) => {
  views.set(channelId, view);
};

export const forgetChannelView = (channelId: number) => {
  views.delete(channelId);
};

// For tests
export const clearChannelViews = () => views.clear();

/**
 * The view to put a channel back in when it is opened, or null to open it as
 * usual. In order: a message link wins (and forgets the view); a channel
 * with unread messages opens at the unread line; one you left at the bottom
 * opens at the bottom.
 */
export const viewToRestore = (
  channelId: number,
  {
    linkedMessageId,
    unreadCount,
  }: { linkedMessageId?: number; unreadCount?: number },
): ChannelView | null => {
  if (linkedMessageId) {
    forgetChannelView(channelId);
    return null;
  }
  const view = views.get(channelId);
  if (!view || view.atBottom) return null;
  if (unreadCount && unreadCount > 0) return null;
  return view;
};

const messageRows = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]"));

/**
 * The list's view now: the first message row whose bottom is below the
 * list's top (rows are in order, so a binary search), or null when there is
 * none. Away from the newest page (hasNewer) it is never at the bottom.
 */
export const captureChannelView = (
  container: HTMLElement,
  hasNewer: boolean,
): ChannelView | null => {
  const rows = messageRows(container);
  if (rows.length === 0) return null;
  const top = container.getBoundingClientRect().top;
  let low = 0;
  let high = rows.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (rows[mid].getBoundingClientRect().bottom > top) high = mid;
    else low = mid + 1;
  }
  const anchorId = Number(rows[low].dataset.messageId);
  if (!anchorId) return null;
  return {
    anchorId,
    offset: rows[low].getBoundingClientRect().top - top,
    atBottom: !hasNewer && isNearBottom(container),
  };
};

/**
 * Scrolls the list so the view's message is where it was. False when the
 * message isn't in the list (deleted meanwhile).
 */
export const applyChannelView = (
  container: HTMLElement,
  view: ChannelView,
): boolean => {
  const row = container.querySelector<HTMLElement>(
    `[data-message-id="${view.anchorId}"]`,
  );
  if (!row) return false;
  container.scrollTop +=
    row.getBoundingClientRect().top -
    container.getBoundingClientRect().top -
    view.offset;
  return true;
};

/**
 * Keeps the channel's view up to date while its list is shown and
 * positioned (`active`): on every scroll, as you scroll and as the list
 * follows new messages, and once when it becomes active.
 */
export const useChannelViewMemory = (
  containerRef: RefObject<HTMLElement | null>,
  channelId: number,
  { active, hasNewer }: { active: boolean; hasNewer: boolean },
) => {
  useEffect(() => {
    const container = containerRef.current;
    if (!active || !container) return;
    const save = () => {
      const view = captureChannelView(container, hasNewer);
      if (view) saveChannelView(channelId, view);
    };
    save();
    container.addEventListener("scroll", save, { passive: true });
    return () => container.removeEventListener("scroll", save);
  }, [containerRef, channelId, active, hasNewer]);
};
