import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";
import {
  getMessageListController,
  getChannelController,
  parseHtmlElement,
  appendMessageToContainer,
} from "utils/notifications/dom_utils";
import { BrowserNotifications } from "utils/browser_notifications";
import { formatTimeForNotification } from "utils/time_format";

/**
 * Strategy for handling new_message notifications.
 */
export class NewMessageStrategy extends BaseNotificationStrategy {
  handle(data) {
    // Show browser notification if conditions are met
    this.showBrowserNotificationIfNeeded(data);

    // Display in current channel if user is viewing it
    if (this.shouldProcessForCurrentChannel(data)) {
      this.displayMessageInCurrentChannel(data);
    }
  }

  showBrowserNotificationIfNeeded(data) {
    // Check if browser notifications are enabled
    if (!this.areBrowserNotificationsEnabled()) {
      return;
    }

    // Don't show notification if user is viewing the channel
    if (this.isViewingChannelOrThread(data)) {
      return;
    }

    // Don't show notification if page is in focus
    if (this.isPageInFocus()) {
      return;
    }

    // Check if this is a DM (channel_kind === "dm" or 2)
    const isDM = data.channel_kind === "dm" || data.channel_kind === 2;

    // Show notification for:
    // - DMs (always show)
    // - Regular channel messages (user is following the channel, not muted)
    // Note: Mentions are handled by MentionStrategy
    if (isDM) {
      // Always show for DMs
      this.showNotification(data, isDM);
    } else {
      // For regular channels, show notification (user is already a member if they receive this)
      // Muted channels are filtered out on the backend, so we can show the notification
      this.showNotification(data, false);
    }
  }

  showNotification(data, isDM) {
    const title = isDM
      ? data.sender_name
      : `New message in ${data.channel_name}`;
    const body = `${data.sender_name}: ${data.message_preview}`;

    BrowserNotifications.showNotification(title, {
      body: body,
      tag: `channel-${data.channel_id}`, // Replace notifications for same channel
      data: {
        channelId: data.channel_id,
      },
    });
  }

  displayMessageInCurrentChannel(data) {
    const messageListController = getMessageListController(this.application);
    const channelController = getChannelController(this.application);

    if (!messageListController) {
      // Message-list controller not found - likely on new_dm page or channel list
      return;
    }

    // Use the server-rendered HTML if available, otherwise fall back to client rendering
    const messageHtml = data.message_html || this.renderMessage(data);

    // Parse the HTML to extract the message ID
    const messageElement = parseHtmlElement(messageHtml);
    if (!messageElement) {
      return;
    }

    // Check if message already exists in the DOM to prevent duplicates
    // This can happen when own_message notification arrives after AJAX response
    const messageId = messageElement.getAttribute("data-message-id");
    if (messageId) {
      const existingMessage =
        messageListController.messagesTarget.querySelector(
          `[data-message-id="${messageId}"]`
        );
      if (existingMessage) {
        // Message already exists, skip adding it
        return;
      }
    }

    // Call the message-list controller's message handling methods
    // This will remove the "No messages yet" placeholder and create a container if needed
    messageListController.removeNoMessagesPlaceholder();

    // Find the messages container - use the same logic as message_form_controller
    const messagesTarget = messageListController.messagesTarget;
    
    // First, try to find the container that removeNoMessagesPlaceholder creates (space-y-4)
    let messagesContainer = messagesTarget.querySelector(".space-y-4");
    
    // If no space-y-4 container, try to find container by looking for message elements or demarcation line
    if (!messagesContainer) {
      messagesContainer = messagesTarget.querySelector(
        '[data-demarcation="new-messages"]'
      )?.parentElement;
    }

    // If no demarcation line, find the div that contains message elements
    if (!messagesContainer) {
      const firstMessage = messagesTarget.querySelector("[data-message-id]");
      messagesContainer = firstMessage ? firstMessage.parentElement : null;
    }

    // If still no container, find any div inside messagesTarget (messages wrapper)
    if (!messagesContainer) {
      messagesContainer = messagesTarget.querySelector("div");
    }

    // Final fallback: use the messagesTarget directly
    if (!messagesContainer) {
      messagesContainer = messagesTarget;
    }

    // Pass timestamp to ensure correct chronological ordering
    appendMessageToContainer(
      messageElement,
      messagesContainer,
      data.timestamp
    );

    // Mark channel as read since user is viewing it and saw the message
    if (this.subscription && data.channel_id) {
      this.subscription.perform("mark_as_read", {
        channel_id: data.channel_id,
      });
    }

    // Scroll to bottom after adding the message
    if (channelController) {
      setTimeout(() => {
        channelController.scrollToBottom();
      }, 100);
    } else {
      // Fallback: find scroll-manager directly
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
          setTimeout(() => {
            scrollManagerController.scrollToBottom();
          }, 100);
        }
      }
    }
  }

  renderMessage(data) {
    // Create a simple message HTML structure
    return `
      <div class="flex items-start space-x-3 p-4 hover:bg-gray-50">
        <div class="shrink-0">
          <div class="w-8 h-8 bg-purple-500 rounded-full flex items-center justify-center text-white text-sm font-medium">
            ${data.sender_name.charAt(0).toUpperCase()}
          </div>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center space-x-2">
            <p class="text-sm font-medium text-gray-900">${data.sender_name}</p>
            <p class="text-xs text-gray-500">${formatTimeForNotification(
              data.timestamp
            )}</p>
          </div>
          <p class="text-sm text-gray-800 mt-1">${data.message_preview}</p>
        </div>
      </div>
    `;
  }
}
