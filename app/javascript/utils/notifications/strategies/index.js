/**
 * Central export point for all notification strategies.
 * This allows easy registration and lookup of strategies by notification type.
 */
import { NewMessageStrategy } from "utils/notifications/strategies/new_message_strategy";
import { MentionStrategy } from "utils/notifications/strategies/mention_strategy";
import { ThreadReplyStrategy } from "utils/notifications/strategies/thread_reply_strategy";
import { ThreadUnreadCountsStrategy } from "utils/notifications/strategies/thread_unread_counts_strategy";
import { UnreadCountsStrategy } from "utils/notifications/strategies/unread_counts_strategy";
import { ReactionUpdateStrategy } from "utils/notifications/strategies/reaction_update_strategy";
import { NewChannelStrategy } from "utils/notifications/strategies/new_channel_strategy";
import { MessageEditStrategy } from "utils/notifications/strategies/message_edit_strategy";
import { MessageDeleteStrategy } from "utils/notifications/strategies/message_delete_strategy";

/**
 * Strategy registry mapping notification types to their handler classes.
 */
export const STRATEGY_REGISTRY = {
  new_message: NewMessageStrategy,
  mention: MentionStrategy,
  own_message: NewMessageStrategy, // Uses same strategy as new_message
  thread_reply: ThreadReplyStrategy,
  own_thread_reply: ThreadReplyStrategy, // Uses same strategy as thread_reply
  thread_unread_counts: ThreadUnreadCountsStrategy,
  unread_counts: UnreadCountsStrategy,
  reaction_update: ReactionUpdateStrategy,
  new_channel: NewChannelStrategy,
  message_edit: MessageEditStrategy,
  message_delete: MessageDeleteStrategy,
};

/**
 * Gets the appropriate strategy class for a notification type.
 * @param {string} type - The notification type
 * @returns {class|null} The strategy class or null if not found
 */
export function getStrategyForType(type) {
  return STRATEGY_REGISTRY[type] || null;
}
