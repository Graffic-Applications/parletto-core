import Dialog from "@stimulus-components/dialog";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Dialog {
  // Note: We don't use static targets because the dialog is created dynamically
  // and isn't in the controller's element tree
  static values = {
    messageId: Number,
    channelId: Number,
  };

  connect() {
    super.connect();
    // Store this controller instance globally so event handlers can access it
    if (!window.messageDeleteControllers) {
      window.messageDeleteControllers = {};
    }
    const instanceId = `message-delete-${Date.now()}-${Math.random()}`;
    this.instanceId = instanceId;
    window.messageDeleteControllers[instanceId] = this;

    // Create dialog element if it doesn't exist (shared across all instances)
    if (!this._dialogElement) {
      this.createDialog();
    }
  }

  disconnect() {
    super.disconnect();
    // Clean up global reference
    if (window.messageDeleteControllers && this.instanceId) {
      delete window.messageDeleteControllers[this.instanceId];
    }
  }

  get dialog() {
    return (
      this._dialogElement ||
      document.querySelector('[data-message-delete-target="dialog"]')
    );
  }

  get confirmButtonTarget() {
    return (
      this._confirmButtonElement ||
      document.querySelector('[data-message-delete-target="confirmButton"]')
    );
  }

  createDialog() {
    // Check if dialog already exists (shared dialog for all message delete instances)
    let dialog = document.querySelector(
      '[data-message-delete-target="dialog"]'
    );
    if (dialog) {
      this._dialogElement = dialog;
      // Find confirm button if it exists
      const confirmButton = dialog.querySelector(
        '[data-message-delete-target="confirmButton"]'
      );
      if (confirmButton) {
        this._confirmButtonElement = confirmButton;
      }
      return;
    }

    dialog = document.createElement("dialog");
    dialog.dataset.messageDeleteTarget = "dialog";
    dialog.dataset.action = "click->message-delete#backdropClose";

    const content = document.createElement("div");
    content.className =
      "bg-white rounded-lg shadow-xl w-full max-w-md mx-4 relative";

    // Store reference to this controller instance for event handlers
    const controllerRef = this;

    // Close button
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className =
      "absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors";
    closeButton.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    `;
    closeButton.addEventListener("click", (e) => {
      e.preventDefault();
      // Find the controller instance that opened the dialog
      const currentDialog = e.target.closest("dialog");
      if (currentDialog && currentDialog.dataset.controllerInstance) {
        const storedController =
          window.messageDeleteControllers?.[
            currentDialog.dataset.controllerInstance
          ];
        if (storedController) {
          storedController.closeModal();
          return;
        }
      }
      // Fallback to the controller that created the dialog
      controllerRef.closeModal();
    });

    // Dialog content
    const dialogContent = document.createElement("div");
    dialogContent.className = "p-6";

    // Header with icon
    const header = document.createElement("div");
    header.className = "flex items-center gap-3 mb-4 pr-8";

    const iconContainer = document.createElement("div");
    iconContainer.className =
      "w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0";
    iconContainer.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-red-600">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
        <line x1="12" y1="9" x2="12" y2="13"></line>
        <line x1="12" y1="17" x2="12.01" y2="17"></line>
      </svg>
    `;

    const headerText = document.createElement("div");
    const title = document.createElement("h2");
    title.className = "text-xl font-semibold text-gray-900";
    title.textContent = "Delete Message";
    const subtitle = document.createElement("p");
    subtitle.className = "text-sm text-gray-600";
    subtitle.textContent = "This action cannot be undone";
    headerText.appendChild(title);
    headerText.appendChild(subtitle);

    header.appendChild(iconContainer);
    header.appendChild(headerText);

    // Message text
    const messageText = document.createElement("p");
    messageText.className = "text-gray-700 mb-6";
    messageText.textContent =
      "The deleted message will be replaced by a deleted message indicator.";

    // Buttons
    const buttonsContainer = document.createElement("div");
    buttonsContainer.className = "flex gap-3 justify-end";

    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className =
      "bg-white hover:bg-gray-50 text-gray-700 font-medium py-2 px-4 rounded-md border border-gray-300 hover:border-gray-400 transition-colors";
    cancelButton.textContent = "Cancel";
    cancelButton.addEventListener("click", (e) => {
      e.preventDefault();
      controllerRef.closeModal();
    });

    const confirmButton = document.createElement("button");
    confirmButton.type = "button";
    confirmButton.className =
      "bg-red-600 hover:bg-red-700 text-white font-medium py-2 px-4 rounded-md transition-colors";
    confirmButton.dataset.messageDeleteTarget = "confirmButton";
    confirmButton.textContent = "Delete Message";
    confirmButton.addEventListener("click", (e) => {
      e.preventDefault();
      // Find the controller instance that opened the dialog (stored in dialog dataset)
      const currentDialog = e.target.closest("dialog");
      if (currentDialog && currentDialog.dataset.controllerInstance) {
        // Use the stored controller reference
        const storedController =
          window.messageDeleteControllers?.[
            currentDialog.dataset.controllerInstance
          ];
        if (storedController) {
          storedController.confirmDelete(e);
          return;
        }
      }
      // Fallback to the controller that created the dialog
      controllerRef.confirmDelete(e);
    });

    buttonsContainer.appendChild(cancelButton);
    buttonsContainer.appendChild(confirmButton);

    dialogContent.appendChild(header);
    dialogContent.appendChild(messageText);
    dialogContent.appendChild(buttonsContainer);

    content.appendChild(closeButton);
    content.appendChild(dialogContent);
    dialog.appendChild(content);
    document.body.appendChild(dialog);

    // Store references for Stimulus targets manually
    // Note: We can't use Stimulus targets for dynamically created elements that aren't
    // in the controller's element tree, so we'll access them directly via querySelector
    this._dialogElement = dialog;
    this._confirmButtonElement = confirmButton;
  }

  delete(event) {
    event.preventDefault();
    event.stopPropagation();
    // Store the message and channel IDs and controller instance on the dialog
    const dialog = this.dialog;
    if (dialog) {
      dialog.dataset.messageId = this.messageIdValue;
      dialog.dataset.channelId = this.channelIdValue;
      dialog.dataset.controllerInstance = this.instanceId;
    }
    this.openModal();
  }

  openModal(event) {
    if (event) event.preventDefault();
    const dialog = this.dialog;
    if (dialog) {
      dialog.showModal();
    } else {
      console.error("Dialog not found");
    }
  }

  closeModal(event) {
    if (event) event.preventDefault();
    const dialog = this.dialog;
    if (dialog) {
      dialog.close();
    }
  }

  async confirmDelete(event) {
    if (event) event.preventDefault();

    const confirmButton = this.confirmButtonTarget;
    const originalText = confirmButton.textContent;
    confirmButton.textContent = "Deleting...";
    confirmButton.disabled = true;

    // Get message and channel IDs from the dialog (stored when dialog was opened)
    const dialog = this.dialog;
    const messageId = dialog?.dataset.messageId || this.messageIdValue;
    const channelId = dialog?.dataset.channelId || this.channelIdValue;

    try {
      const response = await fetch(
        `/channels/${channelId}/messages/${messageId}`,
        {
          method: "DELETE",
          headers: {
            "X-CSRF-Token": getCSRFToken(),
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();

      if (!data.success) {
        console.error("Failed to delete message:", data.errors);
        const errorMessage =
          data.errors?.join(", ") || "Failed to delete message";
        alert(errorMessage);
        confirmButton.textContent = originalText;
        confirmButton.disabled = false;
        return;
      }

      // Close the dialog
      this.closeModal();

      // Update the message display with new HTML
      if (data.html) {
        this.updateMessageFromHtml(data.html);
      }
    } catch (error) {
      console.error("Error deleting message:", error);
      alert("Failed to delete message. Please try again.");
      confirmButton.textContent = originalText;
      confirmButton.disabled = false;
    }
  }

  updateMessage(html) {
    // This will be called by WebSocket updates
    this.updateMessageFromHtml(html);
  }

  updateMessageFromHtml(html) {
    const temp = document.createElement("div");
    temp.innerHTML = html;

    const updatedMessage = temp.querySelector(
      `[data-message-id="${this.messageIdValue}"]`
    );
    if (!updatedMessage) {
      return;
    }

    // Find the actual message element in the DOM
    const messageElement = document.querySelector(
      `[data-message-id="${this.messageIdValue}"]`
    );

    if (messageElement) {
      // Replace the entire message element
      messageElement.outerHTML = updatedMessage.outerHTML;
      // Stimulus will automatically connect controllers based on data-controller attributes
      // when elements are added to the DOM
    }
  }
}
