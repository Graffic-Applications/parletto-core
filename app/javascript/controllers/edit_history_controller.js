import { Controller } from "@hotwired/stimulus";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Controller {
  static values = {
    messageId: Number,
    channelId: Number,
  };

  connect() {
    // Create dialog element if it doesn't exist
    if (!this.dialog) {
      this.createDialog();
    }
  }

  get dialog() {
    return document.querySelector('[data-edit-history-target="dialog"]');
  }

  createDialog() {
    const dialog = document.createElement("dialog");
    dialog.dataset.editHistoryTarget = "dialog";
    dialog.dataset.action = "click->edit-history#backdropClose";

    const content = document.createElement("div");
    content.dataset.editHistoryTarget = "content";
    content.className =
      "p-0 bg-white rounded-lg shadow-xl w-full max-w-2xl mx-4 max-h-[80vh] overflow-hidden";

    dialog.appendChild(content);
    document.body.appendChild(dialog);
  }

  async show(event) {
    event.preventDefault();
    event.stopPropagation();

    const dialog = this.dialog || this.createDialog();
    const content = dialog.querySelector(
      '[data-edit-history-target="content"]'
    );

    // Show loading state
    content.innerHTML = `
      <div class="p-4">
        <div class="flex items-center justify-center py-8">
          <div class="text-gray-500">Loading edit history...</div>
        </div>
      </div>
    `;

    // Open dialog
    dialog.showModal();

    try {
      const response = await fetch(
        `/channels/${this.channelIdValue}/messages/${this.messageIdValue}/edit_history`,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
            "X-CSRF-Token": getCSRFToken(),
          },
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();

      if (data.success && data.html) {
        content.innerHTML = data.html;
        // Attach close button handler since HTML is dynamically inserted
        const closeButton = content.querySelector('[data-action*="close"]');
        if (closeButton) {
          closeButton.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.close();
          });
        }
      } else {
        content.innerHTML = `
          <div class="p-4">
            <div class="text-red-600">Failed to load edit history.</div>
          </div>
        `;
      }
    } catch (error) {
      console.error("Error loading edit history:", error);
      content.innerHTML = `
        <div class="p-4">
          <div class="text-red-600">Error loading edit history. Please try again.</div>
        </div>
      `;
    }
  }

  close(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }

    const dialog = this.dialog;
    if (dialog) {
      dialog.close();
    }
  }

  backdropClose(event) {
    // Close dialog when clicking on backdrop
    if (event.target === this.dialog) {
      this.close();
    }
  }
}
