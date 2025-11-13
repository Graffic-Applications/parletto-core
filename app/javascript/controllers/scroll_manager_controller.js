import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["messages"];

  connect() {
    // Handle initial scroll behavior only once on page load
    if (!this.hasHandledInitialScroll) {
      this.hasHandledInitialScroll = true;
      this.handleInitialScroll();
    }
  }

  scrollToBottom() {
    if (!this.hasMessagesTarget) return;
    const container = this.messagesTarget;
    // Use requestAnimationFrame to ensure DOM is updated before scrolling
    requestAnimationFrame(() => {
      // Use scrollHeight to ensure we scroll to the actual bottom
      container.scrollTop = container.scrollHeight;
      // Re-assert after layout settles (in case content is still loading)
      requestAnimationFrame(() => {
        container.scrollTop = container.scrollHeight;
      });
    });
  }

  handleInitialScroll() {
    if (!this.hasMessagesTarget) return;

    // Wait for DOM to be ready
    setTimeout(() => {
      const newMessagesDemarcation = this.messagesTarget.querySelector(
        '[data-demarcation="new-messages"]'
      );

      if (newMessagesDemarcation) {
        // There are new messages - scroll to show the furthest back recent message
        this.scrollToShowNewMessages(newMessagesDemarcation);
      } else {
        // No highlighted message, scroll to bottom
        requestAnimationFrame(() => {
          this.scrollToBottom();
          // Re-assert after layout settles
          requestAnimationFrame(() => this.scrollToBottom());
          setTimeout(() => this.scrollToBottom(), 250);
        });
      }
    }, 100);
  }

  scrollToShowNewMessages(demarcationElement) {
    if (!this.hasMessagesTarget) return;

    // Get the first new message after the demarcation
    const newMessages = Array.from(
      this.messagesTarget.querySelectorAll("[data-message-id]")
    );
    const demarcationIndex = Array.from(this.messagesTarget.children).indexOf(
      demarcationElement
    );

    // Find the first message after the demarcation
    let firstNewMessage = null;
    for (
      let i = demarcationIndex + 1;
      i < this.messagesTarget.children.length;
      i++
    ) {
      const child = this.messagesTarget.children[i];
      if (child.querySelector("[data-message-id]")) {
        firstNewMessage = child;
        break;
      }
    }

    if (firstNewMessage) {
      // Scroll to show the first new message at the top of the viewport
      firstNewMessage.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      // Fallback to bottom if no new messages found
      this.scrollToBottom();
    }
  }
}
