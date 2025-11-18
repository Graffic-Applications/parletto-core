import { Controller } from "@hotwired/stimulus";
import { buildTrimmedSubmission } from "utils/message_submission";
import { getCSRFToken } from "utils/csrf_token";
import { handleShiftEnterInList } from "utils/trix_list_handler";
import {
  getMessageListController,
  getChannelController,
  parseHtmlElement,
  appendMessageToContainer,
} from "utils/notifications/dom_utils";

export default class extends Controller {
  static targets = ["form", "content"];

  connect() {
    this.setupEditorShortcuts();
    this.checkArchivedStatus();
  }

  checkArchivedStatus() {
    if (!this.hasContentTarget) return;

    // Check if channel is archived from data attribute
    const isArchived = this.contentTarget.dataset.channelArchived === "true";
    if (isArchived) {
      this.disableEditor();
    }
  }

  disableEditor() {
    if (!this.hasContentTarget) return;

    // Disable the textarea
    const textarea = this.contentTarget;
    if (textarea.tagName === "TEXTAREA") {
      textarea.setAttribute("disabled", "disabled");
    }

    // Disable Trix editor
    const trixEditor = textarea.parentElement?.querySelector("trix-editor");
    if (trixEditor) {
      trixEditor.setAttribute("contenteditable", "false");
      trixEditor.classList.add("opacity-50", "cursor-not-allowed");
      trixEditor.classList.remove("cursor-text");
    }

    // Disable submit button
    const submitButton = this.formTarget?.querySelector(
      'button[type="submit"]'
    );
    if (submitButton) {
      submitButton.setAttribute("disabled", "disabled");
      submitButton.classList.remove(
        "bg-teal-600",
        "hover:bg-teal-700",
        "cursor-pointer"
      );
      submitButton.classList.add("bg-gray-400", "cursor-not-allowed");
    }
  }

  setupEditorShortcuts() {
    if (!this.hasContentTarget) return;
    if (this.contentTarget.tagName !== "TRIX-EDITOR") return;

    // Bind once and keep reference for cleanup if needed later
    if (!this._onEditorKeydown) {
      this._onEditorKeydown = (e) => {
        // Submit on Enter (without Shift)
        if (e.key === "Enter" && !e.shiftKey) {
          // Don't submit if channel is archived
          if (this.contentTarget.dataset.channelArchived === "true") {
            return;
          }

          // Don't submit if mention autocomplete dropdown is open
          // Check both the dropdown visibility and the editor's active marker
          const mentionDropdown = document.querySelector(
            '[data-mention-autocomplete-target="dropdown"]'
          );
          const isAutocompleteActive = this.contentTarget.hasAttribute(
            "data-autocomplete-active"
          );
          if (
            (mentionDropdown &&
              !mentionDropdown.classList.contains("hidden")) ||
            isAutocompleteActive
          ) {
            return; // Let mention autocomplete handle the Enter key
          }

          e.preventDefault();
          // Dispatch submit on the form; Stimulus will handle via submit->message-form#submitForm
          const event = new Event("submit", {
            bubbles: true,
            cancelable: true,
          });
          this.formTarget.dispatchEvent(event);
        }
        // Shift+Enter: create new list item if in a list, otherwise allow newline
        else if (e.key === "Enter" && e.shiftKey) {
          const editor = this.contentTarget.editor;
          if (editor) {
            const handled = handleShiftEnterInList(editor);
            if (handled) {
              e.preventDefault();
            }
            // If not handled (not in a list), allow default behavior (newline)
          }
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
    // Prevent submission if channel is archived
    if (
      this.hasContentTarget &&
      this.contentTarget.dataset.channelArchived === "true"
    ) {
      event.preventDefault();
      return;
    }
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
      return;
    }

    // Remove the "No messages yet" placeholder if it exists (for first message)
    this.removeNoMessagesPlaceholder();

    // Store content before clearing in case we need to restore on error
    let storedContent = "";
    if (this.contentTarget.tagName === "TRIX-EDITOR") {
      // For Trix, prefer the hidden input value (what gets submitted)
      const hiddenInput = form.querySelector('input[name="message[content]"]');
      storedContent = hiddenInput
        ? hiddenInput.value || ""
        : this.contentTarget.innerHTML || "";
    } else {
      storedContent = this.contentTarget.value || "";
    }

    // Clear the form immediately for better UX
    this.clearForm();

    fetch(form.action, {
      method: "POST",
      body: formData,
      credentials: "same-origin", // Ensure cookies are sent
      headers: {
        "X-CSRF-Token": getCSRFToken(),
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return response.json();
      })
      .then((data) => {
        if (!data.success) {
          console.error("Failed to send message:", data.errors);
          // Restore form content on error
          if (this.contentTarget.tagName === "TRIX-EDITOR") {
            this.contentTarget.editor.loadHTML(storedContent);
          } else {
            this.contentTarget.value = storedContent;
          }
        } else {
          // If redirect_url is provided (e.g., for DM creation), redirect to that URL
          if (data.redirect_url) {
            window.location.href = data.redirect_url;
          } else {
            // Add message to DOM if HTML is provided (no page refresh)
            if (data.html) {
              this.addMessageToDOM(data.html);
            } else {
              // Fallback: if no HTML, wait for websocket message
              // Check if we're on a channel page (not new DM page)
              const channelMatch = form.action.match(
                /\/channels\/(\d+)\/messages/
              );
              if (channelMatch) {
                // On channel page, wait for websocket message or scroll
                this.scrollToBottom();
              } else {
                // On new DM page, need to redirect since we don't have HTML
                // This should not happen if controller returns HTML, but fallback just in case
                console.warn(
                  "No HTML returned and not on channel page, message will appear via websocket"
                );
                this.scrollToBottom();
              }
            }
          }
        }
      })
      .catch((error) => {
        console.error("Error sending message:", error);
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

  addMessageToDOM(messageHtml) {
    const messageListController = getMessageListController(this.application);
    const channelController = getChannelController(this.application);

    if (!messageListController) {
      // Message-list controller not found - likely on new_dm page
      return;
    }

    // Remove the "No messages yet" placeholder if it exists
    messageListController.removeNoMessagesPlaceholder();

    // Find the messages container - look for div containing messages or demarcation line
    const messagesTarget = messageListController.messagesTarget;
    // Try to find container by looking for message elements or demarcation line
    let messagesContainer = messagesTarget.querySelector(
      '[data-demarcation="new-messages"]'
    )?.parentElement;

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

    const messageElement = parseHtmlElement(messageHtml);

    if (messageElement) {
      const messageId = messageElement.getAttribute("data-message-id");

      // Check if message already exists before adding
      if (messageId) {
        const existingMessage = messagesTarget.querySelector(
          `[data-message-id="${messageId}"]`
        );
        if (existingMessage) {
          // Message already exists, skip adding it
          return;
        }
      }

      appendMessageToContainer(messageElement, messagesContainer);

      // Scroll to bottom after adding the message
      if (channelController) {
        setTimeout(() => {
          channelController.scrollToBottom();
        }, 100);
      } else {
        this.scrollToBottom();
      }
    }
  }
}
