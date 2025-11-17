import { Controller } from "@hotwired/stimulus";
import { buildTrimmedSubmission } from "utils/message_submission";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Controller {
  static targets = ["displayContent"];
  static values = {
    messageId: Number,
    channelId: Number,
    canEdit: Boolean,
  };

  connect() {
    // Create dialog element if it doesn't exist
    if (!this.dialog) {
      this.createDialog();
    }
  }

  get dialog() {
    return document.querySelector('[data-message-edit-target="dialog"]');
  }

  createDialog() {
    const dialog = document.createElement("dialog");
    dialog.dataset.messageEditTarget = "dialog";
    dialog.dataset.action = "click->message-edit#backdropClose";

    const content = document.createElement("div");
    content.dataset.messageEditTarget = "content";
    content.className =
      "p-0 bg-white rounded-lg shadow-xl w-full max-w-2xl mx-4 max-h-[80vh] overflow-hidden";

    dialog.appendChild(content);
    document.body.appendChild(dialog);
  }

  async startEdit(event) {
    event.preventDefault();
    event.stopPropagation();

    console.log("startEdit called", {
      canEdit: this.canEditValue,
      messageId: this.messageIdValue,
      channelId: this.channelIdValue,
    });

    if (!this.canEditValue) {
      console.log("Cannot edit - canEditValue is false");
      return;
    }

    const dialog = this.dialog || this.createDialog();
    const content = dialog.querySelector(
      '[data-message-edit-target="content"]'
    );

    // Get the displayContent target - it might be on this element or on a parent message element
    let displayContentElement = null;
    if (this.hasDisplayContentTarget) {
      displayContentElement = this.displayContentTarget;
    } else {
      // Controller is on the button, find the parent message element
      const messageElement = this.element.closest("[data-message-id]");
      if (messageElement) {
        displayContentElement = messageElement.querySelector(
          '[data-message-edit-target="displayContent"]'
        );
      }
    }

    if (!displayContentElement) {
      console.error("Could not find displayContent element");
      return;
    }

    // Get the current message content - extract raw content from displayed HTML
    // by removing mention highlighting spans
    let messageContent = this.extractRawContent(
      displayContentElement.innerHTML
    );

    // Load the edit form
    await this.loadEditForm(content, messageContent);

    // Open dialog
    dialog.showModal();
  }

  extractRawContent(html) {
    // Remove mention highlighting spans to get back to raw content
    // Mentions are wrapped in: <span class="mention" style="...">@username</span>
    const temp = document.createElement("div");
    temp.innerHTML = html;

    // Find all mention spans and replace with just the @username text
    const mentionSpans = temp.querySelectorAll("span.mention");
    mentionSpans.forEach((span) => {
      const text = span.textContent;
      span.replaceWith(document.createTextNode(text));
    });

    return temp.innerHTML;
  }

  async loadEditForm(container, initialContent) {
    // Show loading state
    container.innerHTML = `
      <div class="p-6">
        <div class="flex items-center justify-center py-8">
          <div class="text-gray-500">Loading editor...</div>
        </div>
      </div>
    `;

    try {
      // Fetch the edit form HTML from the server
      const messageId = this.messageIdValue;
      const channelId = this.channelIdValue;

      const response = await fetch(
        `/channels/${channelId}/messages/${messageId}/edit_form`,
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

      if (!data.success || !data.html) {
        throw new Error("Failed to load edit form");
      }

      container.innerHTML = data.html;

      // Attach close button handlers since HTML is dynamically inserted
      const closeButtons = container.querySelectorAll('[data-action*="close"]');
      closeButtons.forEach((button) => {
        button.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.close();
        });
      });

      // Wait for Stimulus controllers to connect and Trix to initialize
      // Use requestAnimationFrame to ensure DOM is ready, then wait for Trix
      requestAnimationFrame(() => {
        const editor = container.querySelector("trix-editor");
        if (editor) {
          // Wait for Trix to be ready
          const tryLoadContent = () => {
            if (editor.editor) {
              editor.editor.loadHTML(initialContent);
              // Focus after content is loaded and place caret at end
              setTimeout(() => {
                try {
                  editor.focus();
                  const doc = editor.editor.getDocument();
                  editor.editor.setSelectedRange([
                    doc.getLength(),
                    doc.getLength(),
                  ]);
                } catch (_) {}
              }, 50);
            } else {
              // Trix not ready yet, try again
              setTimeout(tryLoadContent, 50);
            }
          };
          tryLoadContent();
        }
      });
    } catch (error) {
      console.error("Error loading edit form:", error);
      container.innerHTML = `
        <div class="p-6">
          <div class="text-red-600">Error loading edit form. Please try again.</div>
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
      // Clear form content
      const content = dialog.querySelector(
        '[data-message-edit-target="content"]'
      );
      if (content) {
        const editor = content.querySelector("trix-editor");
        if (editor && editor.editor) {
          editor.editor.loadHTML("");
        }
      }
    }
  }

  backdropClose(event) {
    // Close dialog when clicking on backdrop
    if (event.target === this.dialog) {
      this.close();
    }
  }

  async submitEdit(event) {
    event.preventDefault();
    const form = event.target;

    const editor = form.querySelector("trix-editor");
    if (!editor) {
      console.error("Trix editor not found");
      return;
    }

    const { content, formData, isBlank } = buildTrimmedSubmission({
      form,
      contentElement: editor,
    });

    if (isBlank) {
      return;
    }

    // Add method override
    formData.append("_method", "patch");

    try {
      const response = await fetch(form.action, {
        method: "POST",
        body: formData,
        headers: {
          "X-CSRF-Token": getCSRFToken(),
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();

      if (!data.success) {
        console.error("Failed to update message:", data.errors);
        alert(data.errors?.join(", ") || "Failed to update message");
        return;
      }

      // Update the message display with new HTML
      if (data.html) {
        this.updateMessageFromHtml(data.html);
      }

      // Close the dialog
      this.close();
    } catch (error) {
      console.error("Error updating message:", error);
      alert("Failed to update message. Please try again.");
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

    // Find the actual message element in the DOM (might be parent of this.element)
    const messageElement =
      this.element.closest("[data-message-id]") || this.element;

    // Update content
    const updatedContent = updatedMessage.querySelector(
      '[data-message-edit-target="displayContent"]'
    );
    if (updatedContent) {
      const displayContentElement = messageElement.querySelector(
        '[data-message-edit-target="displayContent"]'
      );
      if (displayContentElement) {
        displayContentElement.innerHTML = updatedContent.innerHTML;
      } else if (this.hasDisplayContentTarget) {
        // Fallback to target if available
        this.displayContentTarget.innerHTML = updatedContent.innerHTML;
      }
    }

    // Update edited indicator
    const editedIndicator = updatedMessage.querySelector(
      '.text-gray-400[title*="Edited"]'
    );
    if (editedIndicator) {
      const timestampSpan = messageElement.querySelector(
        ".text-gray-500.text-xs"
      );
      if (timestampSpan) {
        const existingIndicator = timestampSpan.querySelector(
          '.text-gray-400[title*="Edited"]'
        );
        if (existingIndicator) {
          existingIndicator.replaceWith(editedIndicator.cloneNode(true));
        } else {
          timestampSpan.insertAdjacentHTML(
            "beforeend",
            editedIndicator.outerHTML
          );
        }
      }
    }
  }
}
