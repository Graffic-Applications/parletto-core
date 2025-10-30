import { Controller } from "@hotwired/stimulus";
import { buildTrimmedSubmission, trimTrixHtml } from "utils/message_submission";
import { createConsumer } from "actioncable";

export default class extends Controller {
  static targets = ["messages", "form", "content", "topSentinel"];
  static values = {
    chatRoomId: Number,
    messagesUrl: String,
    oldestId: Number,
    hasMore: Boolean,
  };

  // Keep for backward compatibility where referenced in debug logs
  trimTrixHtml(html) {
    return trimTrixHtml(html);
  }

  connect() {
    // Listen for the notifications WebSocket to be connected
    document.addEventListener(
      "notifications:connected",
      this.handleNotificationsConnected.bind(this)
    );

    // Handle initial scroll behavior
    this.handleInitialScroll();

    // Setup auto-resize for textarea
    this.setupAutoResize();

    // Setup editor shortcuts like Shift+Enter submit
    this.setupEditorShortcuts();

    // Infinite scroll state
    this.isLoadingOlder = false;

    // Attach scroll listener for upward infinite scrolling
    this.onScrollHandler = this.onScroll.bind(this);
    this.messagesTarget.addEventListener("scroll", this.onScrollHandler);
  }

  disconnect() {
    // Clean up event listener
    document.removeEventListener(
      "notifications:connected",
      this.handleNotificationsConnected.bind(this)
    );

    if (this.onScrollHandler) {
      this.messagesTarget.removeEventListener("scroll", this.onScrollHandler);
    }
  }

  onScroll() {
    if (!this.hasMoreValue || this.isLoadingOlder) return;
    // If near the top, load older messages
    if (this.messagesTarget.scrollTop <= 80) {
      this.loadOlderMessages();
    }
  }

  showTopLoader(show) {
    if (!this.hasTopSentinelTarget) return;
    this.topSentinelTarget.classList.toggle("hidden", !show);
  }

  loadOlderMessages() {
    if (!this.messagesUrlValue || !this.oldestIdValue) return;
    this.isLoadingOlder = true;
    this.showTopLoader(true);

    const container = this.messagesTarget;
    const prevScrollHeight = container.scrollHeight;

    const url = `${this.messagesUrlValue}?before_id=${this.oldestIdValue}`;
    fetch(url, {
      headers: {
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      credentials: "same-origin",
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (!data.success) return;

        if (data.html && data.html.length > 0) {
          // Create a wrapper to parse HTML and prepend
          const wrapper = document.createElement("div");
          wrapper.innerHTML = data.html;

          // Insert after the top sentinel if present
          const insertionPoint = this.hasTopSentinelTarget
            ? this.topSentinelTarget.nextSibling
            : container.firstChild;

          const fragments = Array.from(wrapper.childNodes);
          fragments.forEach((node) => {
            container.insertBefore(node, insertionPoint);
          });

          // Update cursor and has_more
          if (data.oldest_id) this.oldestIdValue = parseInt(data.oldest_id, 10);
          this.hasMoreValue = !!data.has_more;

          // Maintain scroll position relative to content
          const newScrollHeight = container.scrollHeight;
          const delta = newScrollHeight - prevScrollHeight;
          container.scrollTop = container.scrollTop + delta;
        } else {
          // No HTML means no more
          this.hasMoreValue = false;
        }
      })
      .catch((e) => console.error("Failed to load older messages:", e))
      .finally(() => {
        this.isLoadingOlder = false;
        this.showTopLoader(false);
      });
  }

  handleNotificationsConnected(event) {
    console.log("Notifications WebSocket connected, marking room as read");
    this.markRoomAsRead();
    // Ensure we show the newest messages at the bottom on connect
    setTimeout(() => this.scrollToBottom(), 150);
  }

  markRoomAsRead() {
    // Get the notifications controller to send the mark_as_read request
    const notificationsElement = document.querySelector(
      '[data-controller*="notifications"]'
    );
    if (!notificationsElement) {
      console.error("Notifications element not found");
      return;
    }

    const notificationsController =
      this.application.getControllerForElementAndIdentifier(
        notificationsElement,
        "notifications"
      );

    if (!notificationsController) {
      console.error("Notifications controller not found");
      return;
    }

    if (!notificationsController.subscription) {
      console.error("Notifications subscription not found");
      return;
    }

    // Send mark_as_read request to the server
    notificationsController.subscription.perform("mark_as_read", {
      channel_id: this.chatRoomIdValue,
    });
  }

  scrollToBottom() {
    this.messagesTarget.scrollTop = this.messagesTarget.scrollHeight;
  }

  handleInitialScroll() {
    // Wait for the DOM to be fully rendered
    setTimeout(() => {
      const newMessagesDemarcation = this.messagesTarget.querySelector(
        '[data-demarcation="new-messages"]'
      );

      if (newMessagesDemarcation) {
        // There are new messages - scroll to show the furthest back recent message
        this.scrollToShowNewMessages(newMessagesDemarcation);
      } else {
        // No new messages - scroll to bottom
        this.scrollToBottom();
        // Re-assert after layout settles
        requestAnimationFrame(() => this.scrollToBottom());
        setTimeout(() => this.scrollToBottom(), 250);
      }
    }, 100);
  }

  scrollToShowNewMessages(demarcationElement) {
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

  removeNoMessagesPlaceholder() {
    // Remove the "No messages yet" placeholder if it exists
    const noMessagesPlaceholder =
      this.messagesTarget.querySelector(".text-center.py-12");
    if (noMessagesPlaceholder) {
      noMessagesPlaceholder.remove();
    }

    // Ensure we have a proper messages container
    let messagesContainer = this.messagesTarget.querySelector(".space-y-4");
    if (!messagesContainer) {
      messagesContainer = document.createElement("div");
      messagesContainer.className = "space-y-4";
      this.messagesTarget.appendChild(messagesContainer);
    }
  }

  clearForm() {
    if (this.hasContentTarget) {
      if (this.contentTarget.tagName === "TRIX-EDITOR") {
        this.contentTarget.editor.loadHTML("");
        this.resizeRichTextEditor();
      } else {
        this.contentTarget.value = "";
        this.resizeTextarea();
      }
    }
  }

  setupAutoResize() {
    if (this.hasContentTarget) {
      // For rich text editor, we need to handle it differently
      if (this.contentTarget.tagName === "TRIX-EDITOR") {
        // Add input event listener for auto-resize
        this.contentTarget.addEventListener(
          "trix-change",
          this.resizeRichTextEditor.bind(this)
        );
        this.contentTarget.addEventListener(
          "trix-initialize",
          this.resizeRichTextEditor.bind(this)
        );

        // Initial resize
        setTimeout(() => this.resizeRichTextEditor(), 100);
      } else {
        // Fallback for regular textarea
        this.contentTarget.addEventListener(
          "input",
          this.resizeTextarea.bind(this)
        );
        this.contentTarget.addEventListener("paste", () => {
          setTimeout(() => this.resizeTextarea(), 10);
        });

        // Initial resize
        this.resizeTextarea();
      }
    }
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
          // Dispatch submit on the form; Stimulus will handle via submit->chat-room#submitForm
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

  resizeRichTextEditor() {
    if (!this.hasContentTarget) return;

    const editor = this.contentTarget;
    const form = this.formTarget;

    // Reset height to auto to get the correct scrollHeight
    editor.style.height = "auto";

    // Calculate the new height based on content
    const scrollHeight = editor.scrollHeight;
    const minHeight = 40; // min-h-10 equivalent (2.5rem = 40px)
    const maxHeight = 128; // max-h-32 equivalent (8rem = 128px)

    // Set the height, constrained by min and max
    const newHeight = Math.max(minHeight, Math.min(scrollHeight, maxHeight));
    editor.style.height = `${newHeight}px`;

    // Adjust form container to expand upward
    const currentHeight = form.offsetHeight;
    const heightDifference =
      newHeight -
      (editor.style.height === "auto"
        ? minHeight
        : parseInt(editor.style.height) || minHeight);

    if (heightDifference !== 0) {
      // Store the original bottom position
      const rect = form.getBoundingClientRect();
      const bottomPosition = rect.bottom;

      // Adjust the form's transform to expand upward
      const currentTransform = form.style.transform || "";
      const translateY = currentTransform.match(/translateY\(([^)]+)\)/);
      const currentTranslateY = translateY ? parseFloat(translateY[1]) : 0;

      // Calculate new translateY to expand upward
      const newTranslateY = currentTranslateY - heightDifference;
      form.style.transform = `translateY(${newTranslateY}px)`;
    }
  }

  resizeTextarea() {
    if (!this.hasContentTarget) return;

    const textarea = this.contentTarget;
    const form = this.formTarget;

    // Reset height to auto to get the correct scrollHeight
    textarea.style.height = "auto";

    // Calculate the new height based on content
    const scrollHeight = textarea.scrollHeight;
    const minHeight = 40; // min-h-10 equivalent (2.5rem = 40px)
    const maxHeight = 128; // max-h-32 equivalent (8rem = 128px)

    // Set the height, constrained by min and max
    const newHeight = Math.max(minHeight, Math.min(scrollHeight, maxHeight));
    textarea.style.height = `${newHeight}px`;

    // Adjust form container to expand upward
    const currentHeight = form.offsetHeight;
    const heightDifference =
      newHeight -
      (textarea.style.height === "auto"
        ? minHeight
        : parseInt(textarea.style.height) || minHeight);

    if (heightDifference !== 0) {
      // Store the original bottom position
      const rect = form.getBoundingClientRect();
      const bottomPosition = rect.bottom;

      // Adjust the form's transform to expand upward
      const currentTransform = form.style.transform || "";
      const translateY = currentTransform.match(/translateY\(([^)]+)\)/);
      const currentTranslateY = translateY ? parseFloat(translateY[1]) : 0;

      // Calculate new translateY to expand upward
      const newTranslateY = currentTranslateY - heightDifference;
      form.style.transform = `translateY(${newTranslateY}px)`;
    }
  }

  // Handle form submission with AJAX for better UX
  submitForm(event) {
    event.preventDefault();

    const form = event.target;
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
      console.log("[chat-room] blocking submit due to isBlank");
      return;
    }

    // Remove the "No messages yet" placeholder if it exists (for first message)
    this.removeNoMessagesPlaceholder();

    // Clear the form immediately for better UX
    this.clearForm();

    fetch(form.action, {
      method: "POST",
      body: formData,
      headers: {
        "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')
          .content,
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
        } else {
          // Scroll to bottom after successfully sending a message
          setTimeout(() => {
            this.scrollToBottom();
          }, 100);
        }
      })
      .catch((error) => {
        console.error("Error sending message:", error);
        // Show user-friendly error message
        alert("Failed to send message. Please try again.");
      });
  }
}
