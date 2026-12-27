import { useState } from "react";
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
  const [previousCounts, setPreviousCounts] = useState(unreadCounts);

  // Set while rendering, so the row moves in the same frame its badge shows
  if (unreadCounts !== previousCounts) {
    setPreviousCounts(unreadCounts);
    const next = bumpRisenUnread(bumpedAt, previousCounts, unreadCounts, dmIds, Date.now());
    if (next !== bumpedAt) setBumpedAt(next);
  }

  return bumpedAt;
}
