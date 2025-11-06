import { BaseNotificationStrategy } from "./base_strategy.js";

/**
 * Strategy for handling unread_counts notifications
 */
export class UnreadCountsStrategy extends BaseNotificationStrategy {
  handle(data) {
    // Initialize unread counts from server
    this.controller.unreadCounts = data.counts || {};

    // Update all badges - use requestAnimationFrame to ensure DOM is ready
    requestAnimationFrame(() => {
      Object.entries(this.controller.unreadCounts).forEach(
        ([channelId, count]) => {
          this.controller.updateUnreadBadge(channelId, count);
        }
      );
    });
  }
}
