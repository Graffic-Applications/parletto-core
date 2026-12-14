import { isSameDay } from "date-fns";
import { Message } from "../../types";
import { isSystemMessage } from "./messageKind";

// A message within this long of the previous one from the same person
// continues its group, as in Slack
export const GROUP_WINDOW_MS = 5 * 60 * 1000;

export interface MessageGrouping {
  // Shown without avatar and name, under the message before it
  isContinuation: boolean;
  // The next message continues this one's group
  hasContinuation: boolean;
}

// Webhook, bot and system messages always stand alone
const groupable = (message: Message): boolean =>
  message.user_id != null &&
  !message.app &&
  !message.user?.bot &&
  !isSystemMessage(message);

// Whether message goes under prev, with no avatar or name of its own
export const continuesGroup = (
  prev: Message | undefined,
  message: Message,
): boolean => {
  if (!prev || !groupable(prev) || !groupable(message)) return false;
  if (prev.user_id !== message.user_id) return false;
  // The "N replies" link sits under a thread root
  if (!prev.thread_root_id && (prev.reply_count ?? 0) > 0) return false;
  // A reply also sent to the channel has its "replied to a thread" line
  if (message.also_in_channel && message.thread_root_id) return false;
  const prevAt = new Date(prev.created_at);
  const at = new Date(message.created_at);
  const gap = at.getTime() - prevAt.getTime();
  return gap >= 0 && gap <= GROUP_WINDOW_MS && isSameDay(prevAt, at);
};

// Grouping of each message of a list, oldest first. breakBeforeId is the
// message a divider ("New messages") goes before: it starts a new group.
export const groupMessages = (
  messages: Message[],
  { breakBeforeId }: { breakBeforeId?: number | null } = {},
): MessageGrouping[] => {
  const continuation = messages.map(
    (message, i) =>
      message.id !== breakBeforeId && continuesGroup(messages[i - 1], message),
  );
  return messages.map((_, i) => ({
    isContinuation: continuation[i],
    hasContinuation: continuation[i + 1] ?? false,
  }));
};
