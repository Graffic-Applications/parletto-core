import { Controller } from "@hotwired/stimulus";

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
        this.updateReactionsDisplay(messageId, data.reactions_html);
      } else {
        console.error("Failed to toggle reaction:", data.error);
      }
    } catch (error) {
      console.error("Error toggling reaction:", error);
    }
  }

  updateReactionsDisplay(messageId, html) {
    // Update all instances of this message's reactions (could be in channel view and thread view)
    const containers = document.querySelectorAll(
      `[data-reactions-container="${messageId}"]`
    );

    // Parse the new HTML once
    const temp = document.createElement("div");
    temp.innerHTML = html.trim();
    const newReactionsSection =
      temp.querySelector(`[data-reactions-container="${messageId}"]`) ||
      (temp.textContent.trim() ? temp.firstElementChild : null);

    if (
      newReactionsSection &&
      newReactionsSection.hasAttribute("data-reactions-container")
    ) {
      // There are reactions - update or insert
      if (containers.length > 0) {
        // Update existing containers
        containers.forEach((container) => {
          if (container && container.parentElement) {
            // Clone the new section for each instance
            const clonedSection = newReactionsSection.cloneNode(true);
            container.parentElement.replaceChild(clonedSection, container);
          }
        });
      } else {
        // No existing container - insert into all message instances
        const messageElements = document.querySelectorAll(
          `[data-message-id="${messageId}"]`
        );
        messageElements.forEach((messageElement) => {
          // Find the area where reactions should go (the flex container with gap-2)
          const reactionsArea = messageElement.querySelector(
            ".mt-2.flex.items-center.gap-2"
          );
          if (reactionsArea) {
            // Clone and insert the new reactions section
            const clonedSection = newReactionsSection.cloneNode(true);
            reactionsArea.appendChild(clonedSection);
          }
        });
      }
    } else {
      // No reactions - remove existing containers
      containers.forEach((container) => {
        if (container && container.parentElement) {
          container.remove();
        }
      });
    }
  }

  getCSRFToken() {
    const token = document.querySelector('meta[name="csrf-token"]');
    return token ? token.getAttribute("content") : "";
  }
}
