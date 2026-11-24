import { Message } from "../../types";
import { isSystemMessage } from "./messageKind";

// Older pages loaded on open to reach the first unread message; beyond
// that the divider goes at the top of the loaded history as "New messages above"
export const UNREAD_LOAD_CAP = 200;

export type FirstUnread =
  | { kind: "found"; messageId: number }
  // The first unread message may be in an older page than the loaded ones
  | { kind: "older" }
  | { kind: "none" };

/**
 * Where the "New messages" divider goes in a channel's loaded history
 * (oldest first): before the first message from someone else created after
 * lastReadAt, the read state captured before the channel was marked read.
 */
export const findFirstUnread = (
  messages: Message[],
  lastReadAt: string | null | undefined,
  currentUserId: number | undefined,
  hasMore: boolean
): FirstUnread => {
  if (!lastReadAt || messages.length === 0) return { kind: "none" };
  const readUntil = Date.parse(lastReadAt);
  if (Number.isNaN(readUntil)) return { kind: "none" };

  const isNew = (message: Message) => Date.parse(message.created_at) > readUntil;
  if (hasMore && isNew(messages[0])) return { kind: "older" };

  const first = messages.find(
    (message) =>
      isNew(message) &&
      message.user_id !== currentUserId &&
      // A join line counts as no unread
      !isSystemMessage(message)
  );
  return first ? { kind: "found", messageId: first.id } : { kind: "none" };
};
