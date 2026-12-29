/**
 * The sidebar's "Unreads only" filter and the order of its sections
 * (PCORE-818, PCORE-872), as in Slack's sidebar Filter and Sort.
 */

export type SidebarSort = "recent" | "alphabetical";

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
 * The channels and DMs whose unread count went up between two unread
 * payloads, as activity now. One missing from the earlier payload isn't counted: that
 * is the first payload after loading, not a new message.
 */
export const bumpRisenUnread = (
  bumpedAt: Record<number, number>,
  previous: UnreadCounts,
  current: UnreadCounts,
  ids: number[],
  now: number
): Record<number, number> => {
  let next = bumpedAt;
  for (const id of ids) {
    const before = previous[id];
    if (before !== undefined && (current[id] || 0) > before) {
      if (next === bumpedAt) next = { ...bumpedAt };
      next[id] = now;
    }
  }
  return next;
};

/** When a row last had a message, in ms since the epoch; 0 if never. */
export const lastActivityAt = (
  channel: { id: number; last_message_at?: string | null },
  bumpedAt: Record<number, number> = {}
): number =>
  Math.max(
    channel.last_message_at ? Date.parse(channel.last_message_at) || 0 : 0,
    bumpedAt[channel.id] ?? 0
  );

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/**
 * A sidebar section's rows in the order chosen from its header menu
 * (PCORE-818 for Direct messages, PCORE-872 for every section).
 * "alphabetical" orders them by name, ignoring case. "recent" puts the
 * newest message first, from the list's last_message_at and the messages
 * that arrived since it loaded (bumpedAt), ties and rows with no message
 * by name. Unread doesn't count: only when the last message was.
 */
export const sortSidebarRows = <
  T extends { id: number; name: string; last_message_at?: string | null },
>(
  rows: T[],
  sort: SidebarSort,
  bumpedAt: Record<number, number> = {}
): T[] => {
  if (sort === "alphabetical") return [...rows].sort(byName);
  return [...rows].sort(
    (a, b) => lastActivityAt(b, bumpedAt) - lastActivityAt(a, bumpedAt) || byName(a, b)
  );
};
