import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";

/**
 * Strategy for handling unread_counts notifications.
 */
export class UnreadCountsStrategy extends BaseNotificationStrategy {
  handle(data) {
    // Initialize unread counts from server
    this.context.unreadCounts = data.counts || {};

    // Update all channel badges
    Object.entries(this.context.unreadCounts).forEach(([channelId, count]) => {
      this.context.updateUnreadBadge(channelId, count);
    });

    // Update organization counts and badges
    if (data.organization_counts) {
      this.context.organizationCounts = data.organization_counts;
      this.context.updateOrganizationBadges(data.organization_counts);
    }
  }
}
