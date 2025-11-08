import { Controller } from "@hotwired/stimulus";
import { buildTrimmedSubmission } from "utils/message_submission";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Controller {
  static targets = ["form", "content"];

  connect() {
    this.setupEditorShortcuts();
  }

  setupEditorShortcuts() {
    if (!this.hasContentTarget) return;
    if (this.contentTarget.tagName !== "TRIX-EDITOR") return;

    // Bind once and keep reference for cleanup if needed later
    if (!this._onEditorKeydown) {
      this._onEditorKeydown = (e) => {
        // Submit on Shift+Enter
        if (e.key === "Enter" && e.shiftKey) {
          e.preventDefault();
          // Dispatch submit on the form; Stimulus will handle via submit->message-form#submitForm
          const event = new Event("submit", {
            bubbles: true,
            cancelable: true,
          });
          this.formTarget.dispatchEvent(event);
        }
      };
    }

    this.contentTarget.addEventListener("keydown", this._onEditorKeydown);
  }

  clearForm() {
    if (!this.hasContentTarget) return;

    if (this.contentTarget.tagName === "TRIX-EDITOR") {
      this.contentTarget.editor.loadHTML("");
      // Trigger resize if auto-resize controller is present
      this.triggerResize();
    } else {
      this.contentTarget.value = "";
      // Trigger resize if auto-resize controller is present
      this.triggerResize();
    }
  }

  triggerResize() {
    // Find the auto-resize controller and trigger resize
    const autoResizeElement = this.contentTarget.closest(
      '[data-controller*="auto-resize"]'
    );
    if (autoResizeElement) {
      const autoResizeController =
        this.application.getControllerForElementAndIdentifier(
          autoResizeElement,
          "auto-resize"
        );
      if (autoResizeController) {
        autoResizeController.resize();
      }
    }
  }

  // Handle form submission with AJAX for better UX
  submitForm(event) {
    const form = event.target;
    event.preventDefault();
    let formData = new FormData(form);

    // Handle rich text content differently
    const {
      content,
      formData: built,
      isBlank,
    } = buildTrimmedSubmission({
      form,
      contentElement: this.contentTarget,
    });
    formData = built;
    if (isBlank) {
      console.log("[MESSAGE_FORM] blocking submit due to isBlank");
      return;
    }

    // Log what we're about to send
    const contentValue = formData.get("message[content]");
    console.log("[MESSAGE_FORM] Submitting form to:", form.action);
    console.log("[MESSAGE_FORM] Content value length:", contentValue?.length || 0);
    console.log("[MESSAGE_FORM] Content value preview (first 500 chars):", contentValue?.substring(0, 500));
    console.log("[MESSAGE_FORM] Content includes 'data-trix-attachment':", contentValue?.includes("data-trix-attachment") || false);
    console.log("[MESSAGE_FORM] Content includes 'sgid':", contentValue?.includes("sgid") || false);
    console.log("[MESSAGE_FORM] Content includes 'action-text-attachment':", contentValue?.includes("action-text-attachment") || false);

    // Remove the "No messages yet" placeholder if it exists (for first message)
    this.removeNoMessagesPlaceholder();

    // Clear the form immediately for better UX
    this.clearForm();

    fetch(form.action, {
      method: "POST",
      body: formData,
      headers: {
        "X-CSRF-Token": getCSRFToken(),
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
    })
      .then(async (response) => {
        console.log("[MESSAGE_FORM] Response status:", response.status, response.statusText);
        if (!response.ok) {
          const errorText = await response.text();
          console.error("[MESSAGE_FORM] Error response body:", errorText);
          try {
            const errorJson = JSON.parse(errorText);
            console.error("[MESSAGE_FORM] Error JSON:", errorJson);
          } catch (e) {
            console.error("[MESSAGE_FORM] Could not parse error as JSON");
          }
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
      })
      .then((data) => {
        console.log("[MESSAGE_FORM] Response data:", data);
        if (!data.success) {
          console.error("[MESSAGE_FORM] Failed to send message:", data.errors);
        } else {
          // If redirect_url is provided (e.g., for DM creation), redirect to that URL
          if (data.redirect_url) {
            window.location.href = data.redirect_url;
          } else {
            // If submitting to an existing channel (from new DM page), redirect to channel
            const channelMatch = form.action.match(/\/channels\/(\d+)\/messages/);
            if (channelMatch) {
              const channelId = channelMatch[1];
              window.location.href = `/channels/${channelId}`;
            } else {
              // Scroll to bottom after successfully sending a message
              this.scrollToBottom();
            }
          }
        }
      })
      .catch((error) => {
        console.error("[MESSAGE_FORM] Error sending message:", error);
        console.error("[MESSAGE_FORM] Error stack:", error.stack);
        // Show user-friendly error message
        alert("Failed to send message. Please try again.");
      });
  }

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
        setTimeout(() => {
          scrollManagerController.scrollToBottom();
        }, 100);
      }
    }
  }
}
