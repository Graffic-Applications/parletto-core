import { Controller } from "@hotwired/stimulus";
import { updateReactionsDisplay } from "utils/reaction_updater";

export default class extends Controller {
  static values = {
    messageId: Number,
    channelId: Number,
    emoji: String,
    currentUserReacted: Boolean,
  };

  connect() {
    // Initialize state
  }

  async toggle(event) {
    event.preventDefault();
    event.stopPropagation();

    const emoji = this.emojiValue;
    const messageId = this.messageIdValue;
    const channelId = this.channelIdValue;

    try {
      const response = await fetch(
        `/channels/${channelId}/messages/${messageId}/reactions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": this.getCSRFToken(),
            Accept: "application/json",
          },
          body: JSON.stringify({ emoji: emoji }),
        }
      );

      const data = await response.json();

      if (data.success) {
        // Update the reactions container for this message
        updateReactionsDisplay(messageId, data.reactions_html);
      } else {
        console.error("Failed to toggle reaction:", data.error);
      }
    } catch (error) {
      console.error("Error toggling reaction:", error);
    }
  }

  getCSRFToken() {
    const token = document.querySelector('meta[name="csrf-token"]');
    return token ? token.getAttribute("content") : "";
  }
}
