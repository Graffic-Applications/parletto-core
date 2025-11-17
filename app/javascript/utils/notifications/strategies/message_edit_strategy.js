import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";
import { getCurrentChannelId } from "utils/notifications/dom_utils";

/**
 * Strategy for handling message_edit notifications.
 */
export class MessageEditStrategy extends BaseNotificationStrategy {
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
    // Find the message element
    const messageElement = document.querySelector(
      `[data-message-id="${messageId}"]`
    );

    if (!messageElement) {
      // Message not in current view, skip update
      return;
    }

    // Parse the updated HTML
    const temp = document.createElement("div");
    temp.innerHTML = html;

    const updatedMessage = temp.querySelector(
      `[data-message-id="${messageId}"]`
    );

    if (!updatedMessage) {
      return;
    }

    // Update the message content
    const updatedContent = updatedMessage.querySelector(
      '[data-message-edit-target="displayContent"]'
    );
    const currentContent = messageElement.querySelector(
      '[data-message-edit-target="displayContent"]'
    );

    if (updatedContent && currentContent) {
      currentContent.innerHTML = updatedContent.innerHTML;
    }

    // Update edited indicator
    const updatedIndicator = updatedMessage.querySelector(
      '.text-gray-400[title*="Edited"]'
    );
    if (updatedIndicator) {
      const timestampSpan = messageElement.querySelector(
        ".text-gray-500.text-xs"
      );
      if (timestampSpan) {
        const existingIndicator = timestampSpan.querySelector(
          '.text-gray-400[title*="Edited"]'
        );
        if (existingIndicator) {
          existingIndicator.replaceWith(updatedIndicator.cloneNode(true));
        } else {
          timestampSpan.insertAdjacentHTML(
            "beforeend",
            updatedIndicator.outerHTML
          );
        }
      }
    }

    // If message-edit controller exists, notify it of the update
    const messageEditController =
      this.application.getControllerForElementAndIdentifier(
        messageElement,
        "message-edit"
      );
    if (messageEditController && messageEditController.updateMessage) {
      messageEditController.updateMessage(html);
    }
  }
}




