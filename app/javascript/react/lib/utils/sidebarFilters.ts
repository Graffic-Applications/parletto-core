/**
 * The sidebar's "Unreads only" filter and the order of its Direct messages
 * (PCORE-818), as in Slack's sidebar Filter and Sort.
 */

export type DmSort = "recent" | "alphabetical";

type UnreadCounts = Record<number, number>;

/**
 * Kept under "Unreads only": a channel or DM with unread messages, and the
 * one that is open, so it doesn't vanish from under the user once read.
 */
export const keptByUnreadsOnly = (
  channelId: number,
  unreadCounts: UnreadCounts,
  currentChannelId: string | undefined
) => (unreadCounts[channelId] || 0) > 0 || String(channelId) === currentChannelId;

/**
 * The DMs whose unread count went up between two unread payloads, as
 * activity now. A DM missing from the earlier payload isn't counted: that
 * is the first payload after loading, not a new message.
 */
export const bumpRisenUnread = (
  bumpedAt: Record<number, number>,
  previous: UnreadCounts,
  current: UnreadCounts,
  dmIds: number[],
  now: number
): Record<number, number> => {
  let next = bumpedAt;
  for (const id of dmIds) {
    const before = previous[id];
    if (before !== undefined && (current[id] || 0) > before) {
      if (next === bumpedAt) next = { ...bumpedAt };
      next[id] = now;
    }
  }
  return next;
};

/**
 * Direct messages in the sidebar's order. "recent" keeps the server's order,
 * newest message first, with those that got a message since it loaded on
 * top, latest first. "alphabetical" orders them by name.
 */
export const sortDirectMessages = <T extends { id: number; name: string }>(
  dms: T[],
  sort: DmSort,
  bumpedAt: Record<number, number> = {}
): T[] => {
  if (sort === "alphabetical") {
    return [...dms].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
    );
  }
  const bumped = dms
    .filter((dm) => bumpedAt[dm.id] !== undefined)
    .sort((a, b) => bumpedAt[b.id] - bumpedAt[a.id]);
  return [...bumped, ...dms.filter((dm) => bumpedAt[dm.id] === undefined)];
};
