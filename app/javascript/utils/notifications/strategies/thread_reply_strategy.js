import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";
import {
  getCurrentChannelId,
  parseHtmlElement,
} from "utils/notifications/dom_utils";

/**
 * Strategy for handling thread_reply and own_thread_reply notifications.
 */
export class ThreadReplyStrategy extends BaseNotificationStrategy {
  handle(data) {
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
        panel.appendChild(messageElement);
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
}
