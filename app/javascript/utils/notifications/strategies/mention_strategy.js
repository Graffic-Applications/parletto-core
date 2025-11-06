import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";
import { NewMessageStrategy } from "utils/notifications/strategies/new_message_strategy";
import {
  ensureNotificationContainer,
  autoRemoveNotification,
} from "utils/notifications/dom_utils";

/**
 * Strategy for handling mention notifications.
 */
export class MentionStrategy extends BaseNotificationStrategy {
  constructor(context) {
    super(context);
    this.newMessageStrategy = new NewMessageStrategy(context);
  }

  handle(data) {
    if (this.shouldProcessForCurrentChannel(data)) {
      // Display in current channel if user is viewing it
      this.newMessageStrategy.displayMessageInCurrentChannel(data);
    } else {
      // Show special mention notification
      this.showMentionNotification(data);
    }
  }

  showMentionNotification(data) {
    const notification = document.createElement("div");
    notification.className =
      "bg-teal-50 border border-teal-200 rounded-lg shadow-lg p-4 mb-2 cursor-pointer hover:bg-teal-100 transition-colors";
    notification.innerHTML = `
      <div class="flex items-start gap-3">
        <div class="shrink-0">
          <div class="w-8 h-8 bg-teal-600 text-white rounded-full flex items-center justify-center text-sm font-bold">
            @
          </div>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-sm font-medium text-teal-900">#${
              data.channel_name
            }</span>
            <span class="text-xs text-teal-600">${new Date(
              data.timestamp
            ).toLocaleTimeString()}</span>
            <span class="text-xs bg-teal-200 text-teal-800 px-2 py-1 rounded-full font-medium">
              Mention
            </span>
          </div>
          <p class="text-sm text-teal-700 mb-1">
            <strong>${data.sender_name}</strong> mentioned you: ${
      data.message_preview
    }
          </p>
        </div>
      </div>
    `;

    // Add click handler to navigate to channel
    notification.addEventListener("click", () => {
      window.location.href = `/channels/${data.channel_id}`;
    });

    // Add to notifications container
    const container = ensureNotificationContainer();
    container.appendChild(notification);

    // Auto-remove after 5 seconds
    autoRemoveNotification(notification, 5000);
  }
}
