/**
 * Base strategy class for notification handlers.
 * All notification strategies should extend this class.
 */
import { getCurrentChannelId } from "utils/notifications/dom_utils";

export class BaseNotificationStrategy {
  /**
   * @param {object} context - The notifications controller context
   */
  constructor(context) {
    this.context = context;
    this.application = context.application;
    this.subscription = context.subscription;
  }

  /**
   * Handles the notification. Must be implemented by subclasses.
   * @param {object} data - The notification data
   */
  handle(data) {
    throw new Error("handle() must be implemented by subclass");
  }

  /**
   * Checks if the notification should be processed for the current channel.
   * @param {object} data - The notification data
   * @returns {boolean} True if should process
   */
  shouldProcessForCurrentChannel(data) {
    if (!data.channel_id) return false;
    const currentChannelId = getCurrentChannelId(this.application);
    return (
      currentChannelId &&
      currentChannelId.toString() === data.channel_id.toString()
    );
  }
}
