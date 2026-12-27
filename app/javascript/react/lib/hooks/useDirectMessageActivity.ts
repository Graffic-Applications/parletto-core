import { useEffect, useRef, useState } from "react";
import { bumpRisenUnread } from "../utils/sidebarFilters";

/**
 * When each DM got a message since the sidebar loaded, from its unread count
 * going up live, so "Recent activity" moves it to the top without
 * refetching the list (PCORE-818).
 */
export function useDirectMessageActivity(
  dmIds: number[],
  unreadCounts: Record<number, number>
): Record<number, number> {
  const [bumpedAt, setBumpedAt] = useState<Record<number, number>>({});
  const previousCounts = useRef(unreadCounts);
  const ids = useRef(dmIds);
  ids.current = dmIds;

  useEffect(() => {
    const previous = previousCounts.current;
    previousCounts.current = unreadCounts;
    if (previous === unreadCounts) return;
    // Unchanged counts return the same object, so nothing re-renders
    setBumpedAt((current) =>
      bumpRisenUnread(current, previous, unreadCounts, ids.current, Date.now())
    );
  }, [unreadCounts]);

  return bumpedAt;
}
