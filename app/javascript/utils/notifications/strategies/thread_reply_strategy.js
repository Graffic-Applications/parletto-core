import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";
import {
  getCurrentChannelId,
  parseHtmlElement,
  isThreadPanelOpen,
} from "utils/notifications/dom_utils";
import { BrowserNotifications } from "utils/browser_notifications";

/**
 * Strategy for handling thread_reply and own_thread_reply notifications.
 */
export class ThreadReplyStrategy extends BaseNotificationStrategy {
  handle(data) {
    // Show browser notification if conditions are met (only for thread_reply, not own_thread_reply)
    if (data.type === "thread_reply") {
      this.showBrowserNotificationIfNeeded(data);
    }

    const currentChannelId = getCurrentChannelId(this.application);
    if (
      !currentChannelId ||
      currentChannelId.toString() !== data.channel_id.toString()
    ) {
      return;
    }

    // Update the thread count in the message if available
    if (data.replies_count !== undefined && data.root_message_id) {
      this.context.updateThreadCount(
        data.root_message_id,
        data.replies_count,
        data.channel_id
      );
    }

    // If thread panel for this root is open, append the reply
    const panel = document.querySelector(
      '[data-thread-panel-target="replies"]'
    );
    if (panel) {
      const messageElement = parseHtmlElement(data.message_html);
      if (messageElement) {
        // Check if message already exists (might have been added via AJAX)
        const messageId = messageElement.getAttribute("data-message-id");
        if (messageId) {
          const existingMessage = panel.querySelector(
            `[data-message-id="${messageId}"]`
          );
          if (existingMessage) {
            // Message already exists, skip adding it
            this.scrollThreadPanelToBottom(panel);
            return;
          }
        }
        panel.appendChild(messageElement);
        // Scroll to bottom after adding the reply
        this.scrollThreadPanelToBottom(panel);
      }

      // If thread panel is open, automatically mark it as read
      const panelRoot = panel.closest('[data-thread-panel-root="true"]');
      if (panelRoot) {
        const rootMessageId = panelRoot.dataset.threadPanelRootMessageIdValue;
        if (rootMessageId === data.root_message_id?.toString()) {
          this.context.markThreadAsRead(data.channel_id, data.root_message_id);
        }
      }
    }
  }

  showBrowserNotificationIfNeeded(data) {
    // Check if browser notifications are enabled
    if (!this.areBrowserNotificationsEnabled()) {
      return;
    }

    // Don't show notification if user is viewing the thread
    if (this.isViewingChannelOrThread(data, data.root_message_id)) {
      return;
    }

    // Don't show notification if page is in focus
    if (this.isPageInFocus()) {
      return;
    }

    // Show browser notification for thread replies
    // Backend already filters out muted threads (unless mentioned), so if we receive this, user should be notified
    const title = `New comment on thread in ${data.channel_name || "Channel"}`;
    const body = `${data.sender_name}: ${data.message_preview}`;

    BrowserNotifications.showNotification(title, {
      body: body,
      tag: `thread-${data.root_message_id}`, // Replace notifications for same thread
      data: {
        channelId: data.channel_id,
        rootMessageId: data.root_message_id,
      },
    });
  }

  scrollThreadPanelToBottom(panel) {
    if (!panel) return;
    // Use requestAnimationFrame to ensure DOM is updated before scrolling
    requestAnimationFrame(() => {
      // Use scrollHeight to ensure we scroll to the actual bottom
      panel.scrollTop = panel.scrollHeight;
      // Re-assert after layout settles (in case content is still loading)
      requestAnimationFrame(() => {
        panel.scrollTop = panel.scrollHeight;
      });
    });
  }
}
