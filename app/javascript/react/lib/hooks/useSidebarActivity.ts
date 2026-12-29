import { useEffect, useRef, useState } from "react";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import { bumpRisenUnread, lastActivityAt } from "../utils/sidebarFilters";

// A message here, someone else's or the user's own
const MESSAGE_EVENTS = new Set(["new_message", "mention", "own_message"]);

/**
 * When each sidebar channel and DM got a message since the list loaded, so
 * "By recent activity" moves it to the top without refetching the list
 * (PCORE-818, PCORE-872). A message event marks it, and so does its unread
 * count going up, which a muted channel's members get without the message.
 * A mark is later than every known activity, so it goes on top even when
 * this device's clock is behind the server's.
 */
export function useSidebarActivity(
  rows: { id: number; last_message_at?: string | null }[],
  unreadCounts: Record<number, number>
): Record<number, number> {
  const [bumpedAt, setBumpedAt] = useState<Record<number, number>>({});
  const previousCounts = useRef(unreadCounts);
  const latest = useRef(rows);
  latest.current = rows;

  const now = (bumped: Record<number, number>) =>
    Math.max(
      Date.now(),
      ...latest.current.map((row) => lastActivityAt(row, bumped) + 1)
    );

  useEffect(() => {
    const previous = previousCounts.current;
    previousCounts.current = unreadCounts;
    if (previous === unreadCounts) return;
    // Unchanged counts return the same object, so nothing re-renders
    setBumpedAt((current) =>
      bumpRisenUnread(
        current,
        previous,
        unreadCounts,
        latest.current.map((row) => row.id),
        now(current)
      )
    );
  }, [unreadCounts]);

  useNotificationSubscription((data) => {
    const channelId = data.channel_id;
    if (!MESSAGE_EVENTS.has(data.type) || channelId == null) return;
    if (!latest.current.some((row) => row.id === channelId)) return;
    setBumpedAt((current) => ({ ...current, [channelId]: now(current) }));
  });

  return bumpedAt;
}
