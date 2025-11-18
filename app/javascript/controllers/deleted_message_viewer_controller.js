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
    return document.querySelector(
      '[data-deleted-message-viewer-target="dialog"]'
    );
  }

  createDialog() {
    const dialog = document.createElement("dialog");
    dialog.dataset.deletedMessageViewerTarget = "dialog";
    dialog.dataset.action = "click->deleted-message-viewer#backdropClose";

    const content = document.createElement("div");
    content.dataset.deletedMessageViewerTarget = "content";
    content.className =
      "p-0 bg-white rounded-lg shadow-xl w-full max-w-2xl mx-4 max-h-[80vh] overflow-y-auto";

    dialog.appendChild(content);
    document.body.appendChild(dialog);
  }

  backdropClose(event) {
    // Close dialog when clicking on backdrop
    if (event.target === this.dialog) {
      this.close();
    }
  }

  async show(event) {
    event.preventDefault();
    event.stopPropagation();

    const dialog = this.dialog || this.createDialog();
    const content = dialog.querySelector(
      '[data-deleted-message-viewer-target="content"]'
    );

    // Show loading state
    content.innerHTML = `
      <div class="p-6">
        <div class="flex items-center justify-center py-8">
          <div class="text-gray-500">Loading...</div>
        </div>
      </div>
    `;

    // Open dialog
    dialog.showModal();

    try {
      // Fetch the message details to get the original content
      const response = await fetch(
        `/channels/${this.channelIdValue}/messages/${this.messageIdValue}`,
        {
          headers: {
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();

      if (data.message) {
        // Render the message content
        this.renderMessageContent(content, data.message);
      } else {
        throw new Error("Message not found");
      }
    } catch (error) {
      console.error("Error loading deleted message:", error);
      content.innerHTML = `
        <div class="p-6">
          <div class="text-red-600">Failed to load message content.</div>
        </div>
      `;
    }
  }

  renderMessageContent(container, message) {
    // Format the message content HTML
    const messageContent = message.content || "";
    const userName = message.user?.name || "Unknown";
    const createdAt = message.created_at
      ? new Date(message.created_at).toLocaleString()
      : "";

    container.innerHTML = `
      <div class="p-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-xl font-semibold text-gray-900">Deleted Message</h2>
          <button
            type="button"
            class="text-gray-400 hover:text-gray-600 transition-colors"
            data-deleted-message-viewer-target="closeButton">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        
        <div class="mb-4 pb-4 border-b border-gray-200">
          <div class="flex items-center gap-2 mb-2">
            <strong class="text-gray-900 text-sm font-semibold">${this.escapeHtml(
              userName
            )}</strong>
            <span class="text-gray-500 text-xs">${this.escapeHtml(
              createdAt
            )}</span>
          </div>
          <div class="inline-flex items-center gap-1 px-2 py-0.5 bg-red-100 text-red-700 text-xs font-medium rounded">
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 6h18"></path>
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>
            </svg>
            <span>Deleted</span>
          </div>
        </div>
        
        <div class="message-prose text-gray-800">
          ${messageContent}
        </div>
      </div>
    `;

    // Manually bind close button event since it's dynamically inserted
    const closeButton = container.querySelector(
      '[data-deleted-message-viewer-target="closeButton"]'
    );
    if (closeButton) {
      closeButton.addEventListener("click", (e) => {
        e.preventDefault();
        this.close(e);
      });
    }
  }

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  close(event) {
    if (event) {
      event.preventDefault();
    }
    const dialog = this.dialog;
    if (dialog) {
      dialog.close();
    }
  }
}
