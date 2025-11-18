import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";
import {
  getCurrentChannelId,
  parseHtmlElement,
} from "utils/notifications/dom_utils";

/**
 * Strategy for handling message_delete notifications.
 */
export class MessageDeleteStrategy extends BaseNotificationStrategy {
  handle(data) {
    const currentChannelId = getCurrentChannelId(this.application);

    // Only update if we're in the same channel
    if (
      currentChannelId &&
      currentChannelId.toString() === data.channel_id.toString()
    ) {
      this.updateMessageDisplay(data.message_id, data.message_html || "");
    }
  }

  updateMessageDisplay(messageId, html) {
    // Find all message elements with this ID (could be in main channel or thread panel)
    const messageElements = document.querySelectorAll(
      `[data-message-id="${messageId}"]`
    );

    if (messageElements.length === 0) {
      // Message not in current view, skip update
      return;
    }

    // Parse the updated HTML
    const updatedMessage = parseHtmlElement(html);
    if (
      !updatedMessage ||
      updatedMessage.getAttribute("data-message-id") !== String(messageId)
    ) {
      return;
    }

    // Update each instance of the message (main channel and thread panel)
    messageElements.forEach((messageElement) => {
      // Replace the entire message element
      messageElement.outerHTML = updatedMessage.outerHTML;
      // Stimulus will automatically connect controllers based on data-controller attributes
      // when elements are added to the DOM
    });
  }
}
