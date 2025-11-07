import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";
import {
  isThreadPanelOpen,
  findThreadBadge,
  getThreadButton,
  createOrUpdateThreadBadge,
  hideThreadBadge,
} from "utils/notifications/dom_utils";

/**
 * Strategy for handling thread_unread_counts notifications.
 * Refactored from the original 149-line handleThreadUnreadCounts method.
 */
export class ThreadUnreadCountsStrategy extends BaseNotificationStrategy {
  handle(data) {
    const rootId = data.root_message_id;
    const unread = data.unread_count || 0;

    // If thread panel is open for this root message, hide the badge
    if (isThreadPanelOpen(rootId)) {
      this.hideBadgeForOpenThread(rootId);
      return;
    }

    // Thread is not open, update badge normally
    this.updateThreadBadge(rootId, unread, data);
  }

  /**
   * Hides the badge when the thread panel is open.
   * @param {string|number} rootId - The root message ID
   */
  hideBadgeForOpenThread(rootId) {
    const button = getThreadButton(rootId);
    if (!button) return;

    const badge = findThreadBadge(rootId);
    hideThreadBadge(badge);
  }

  /**
   * Updates the thread badge with the unread count.
   * @param {string|number} rootId - The root message ID
   * @param {number} unread - The unread count
   * @param {object} data - The full notification data (may include channel_id and replies_count)
   */
  updateThreadBadge(rootId, unread, data = {}) {
    let button = getThreadButton(rootId);

    // If button doesn't exist, try to create it using updateThreadCount
    // This handles the case where thread_unread_counts arrives before thread_reply
    if (
      !button &&
      this.context.updateThreadCount &&
      data.channel_id &&
      data.replies_count !== undefined
    ) {
      this.context.updateThreadCount(
        rootId,
        data.replies_count,
        data.channel_id
      );
      // Try again to get the button after creating it
      button = getThreadButton(rootId);
    }

    if (!button) return;

    if (unread > 0) {
      createOrUpdateThreadBadge(button, unread);
    } else {
      // Hide badge when unread is 0
      const badge = findThreadBadge(rootId);
      hideThreadBadge(badge);
    }
  }
}
