import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";
import { getCurrentChannelId } from "utils/notifications/dom_utils";
import { updateReactionsDisplay } from "utils/reaction_updater";

/**
 * Strategy for handling reaction_update notifications.
 */
export class ReactionUpdateStrategy extends BaseNotificationStrategy {
  handle(data) {
    const currentChannelId = getCurrentChannelId(this.application);

    // Only update if we're in the same channel
    if (
      currentChannelId &&
      currentChannelId.toString() === data.channel_id.toString()
    ) {
      updateReactionsDisplay(data.message_id, data.reactions_html || "");
    }
  }
}
