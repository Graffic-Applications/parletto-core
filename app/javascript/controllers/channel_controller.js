import { Controller } from "@hotwired/stimulus";
import { trimTrixHtml } from "utils/message_submission";

/**
 * ChannelController - Lightweight coordinator for channel functionality
 *
 * This controller coordinates between specialized controllers:
 * - MessageListController: Handles infinite scroll and message loading
 * - MessageFormController: Handles form submission and editor shortcuts
 * - AutoResizeController: Handles auto-resizing of text input
 * - ScrollManagerController: Handles scroll operations
 *
 * This controller primarily handles:
 * - WebSocket notifications connection
 * - Marking channel as read
 * - Backward compatibility methods
 */
export default class extends Controller {
  static values = {
    channelId: Number,
  };

  // Keep for backward compatibility where referenced in debug logs
  trimTrixHtml(html) {
    return trimTrixHtml(html);
  }

  connect() {
    // Listen for the notifications WebSocket to be connected
    document.addEventListener(
      "notifications:connected",
      this.handleNotificationsConnected.bind(this)
    );
  }

  disconnect() {
    // Clean up event listener
    document.removeEventListener(
      "notifications:connected",
      this.handleNotificationsConnected.bind(this)
    );
  }

  handleNotificationsConnected(event) {
    this.markChannelAsRead();
    // Only scroll to bottom on initial connect, not on reconnects
    // Check if we've already handled the initial scroll
    if (!this.hasHandledInitialScroll) {
      this.hasHandledInitialScroll = true;
      // Ensure we show the newest messages at the bottom on connect
      setTimeout(() => {
        this.scrollToBottom();
      }, 150);
    }
  }

  markChannelAsRead() {
    // Get the notifications controller to send the mark_as_read request
    const notificationsElement = document.querySelector(
      '[data-controller*="notifications"]'
    );
    if (!notificationsElement) {
      console.error("Notifications element not found");
      return;
    }

    const notificationsController =
      this.application.getControllerForElementAndIdentifier(
        notificationsElement,
        "notifications"
      );

    if (!notificationsController) {
      console.error("Notifications controller not found");
      return;
    }

    if (!notificationsController.subscription) {
      console.error("Notifications subscription not found");
      return;
    }

    // Send mark_as_read request to the server
    notificationsController.subscription.perform("mark_as_read", {
      channel_id: this.channelIdValue,
    });
  }

  scrollToBottom() {
    // Find the scroll-manager controller to scroll to bottom
    const scrollManagerElement = document.querySelector(
      '[data-controller*="scroll-manager"]'
    );
    if (scrollManagerElement) {
      const scrollManagerController =
        this.application.getControllerForElementAndIdentifier(
          scrollManagerElement,
          "scroll-manager"
        );
      if (scrollManagerController) {
        scrollManagerController.scrollToBottom();
      }
    }
  }

  // Backward compatibility methods for notifications_controller
  removeNoMessagesPlaceholder() {
    // Find the message-list controller to remove placeholder
    const messageListElement = document.querySelector(
      '[data-controller*="message-list"]'
    );
    if (messageListElement) {
      const messageListController =
        this.application.getControllerForElementAndIdentifier(
          messageListElement,
          "message-list"
        );
      if (messageListController) {
        messageListController.removeNoMessagesPlaceholder();
      }
    }
  }
}
