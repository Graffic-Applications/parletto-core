import { Controller } from "@hotwired/stimulus";
import { getCSRFToken } from "utils/csrf_token";
import { buildTrimmedSubmission, trimTrixHtml } from "utils/message_submission";
import { handleShiftEnterInList } from "utils/trix_list_handler";

const DEFAULT_WIDTH = 480;
const MAX_WIDTH = 1124;
const MIN_WIDTH = 320;

// Controls the right-side thread panel: open, close, submit replies, and mark read
export default class extends Controller {
  static values = {
    channelId: Number,
    rootMessageId: Number,
  };

  static targets = ["replies", "form"];

  trimTrixHtml(html) {
    return trimTrixHtml(html);
  }

  connect() {
    // If this controller is attached to the panel root, set panel reference
    this.panel = this.element.matches('[data-thread-panel-root="true"]')
      ? this.element
      : null;

    // Auto-open when rendered as a hidden trigger with IDs
    const hasIds = this.hasChannelIdValue && this.hasRootMessageIdValue;
    const isTrigger =
      !this.panel && hasIds && this.element.dataset.openImmediately === "true";
    if (isTrigger) {
      this.openNow();
    }
  }

  async open(event) {
    if (event && event.preventDefault) event.preventDefault();
    return this.openNow();
  }

  async openNow() {
    try {
      const url = `/channels/${this.channelIdValue}/messages/${this.rootMessageIdValue}/thread`;
      const response = await fetch(url, { headers: { Accept: "text/html" } });
      const html = await response.text();
      this.renderPanel(html);
      this.markRead();
      this.updateUrlToThread();
      // Add highlight to the thread root message
      this.addHighlight();
    } catch (e) {
      // no-op
    }
  }

  close(event) {
    if (event) event.preventDefault();
    const panelEl =
      this.panel || document.querySelector('[data-thread-panel-root="true"]');
    if (panelEl) {
      // Remove highlight from the thread root message
      this.removeHighlight();

      // Reset main messages area right margin
      const messages = document.getElementById("messages");
      if (messages) messages.style.marginRight = "";
      panelEl.remove();
      if (this.panel === panelEl) this.panel = null;
      this.updateUrlToChannel();
    }
  }

  renderPanel(html) {
    const existing = document.querySelector('[data-thread-panel-root="true"]');
    if (existing) {
      // Remove highlight from the previous thread root before removing panel
      const previousController =
        this.application.getControllerForElementAndIdentifier(
          existing,
          "thread-panel"
        );
      if (previousController && previousController.hasRootMessageIdValue) {
        previousController.removeHighlight();
      }
      existing.remove();
    }
    const wrapper = document.createElement("div");
    wrapper.innerHTML = html;
    this.panel = wrapper.firstElementChild;
    document.body.appendChild(this.panel);
    // Initialize resizer and layout adjustments after DOM is ready
    // Use requestAnimationFrame to ensure panel is fully rendered
    requestAnimationFrame(() => {
      this.initializeResizablePanel();
    });
    // Focus reply editor after panel mounts
    this.focusEditorSoon();
    // Setup editor shortcuts like Shift+Enter submit
    this.setupEditorShortcuts();
  }

  async submit(event) {
    event.preventDefault();
    const form = event.target;

    const editor = form.querySelector("trix-editor");
    const { content, formData, isBlank } = buildTrimmedSubmission({
      form,
      contentElement: editor,
    });
    if (isBlank) {
      return;
    }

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

      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();

      if (data && data.success) {
        const temp = document.createElement("div");
        temp.innerHTML = data.html;

        const panelRoot =
          this.panel ||
          form.closest('[data-controller~="thread-panel"]') ||
          document;

        const editorEl = panelRoot.querySelector("trix-editor");
        if (editorEl) {
          editorEl.editor.loadHTML("");
          // Also clear the hidden input to prevent stale data on next submission
          const hiddenInput = form.querySelector(
            'input[name="message[content]"]'
          );
          if (hiddenInput) {
            hiddenInput.value = "";
          }
        }

        // Add the reply message to the thread panel
        const messageElement = temp.firstElementChild;
        let messageAdded = false;
        if (messageElement && this.hasRepliesTarget) {
          // Check if message already exists (might have been added via WebSocket)
          const messageId = messageElement.getAttribute("data-message-id");
          if (messageId) {
            const existingMessage = this.repliesTarget.querySelector(
              `[data-message-id="${messageId}"]`
            );
            if (existingMessage) {
              // Message already exists, skip adding it but still scroll
              messageAdded = true;
            }
          }
          if (!messageAdded) {
            this.repliesTarget.appendChild(messageElement);
            messageAdded = true;
          }
          // Scroll to bottom after adding the reply (or if it already existed)
          this.scrollThreadToBottom();
        }

        // Update root message's context menu to show notifications are now ON
        if (data.root_message_id && data.thread_participation) {
          this.updateRootMessageContextMenu(
            data.root_message_id,
            data.thread_participation.muted
          );
        }

        this.markRead();
      } else {
        const errors =
          data && data.errors
            ? data.errors.join(", ")
            : "Reply could not be created.";
        alert(errors);
      }
    } catch (e) {
      // Silently ignore network errors here to avoid intrusive alerts
      console.error("Thread reply network error", e);
    }
  }

  async markRead() {
    try {
      await fetch(
        `/channels/${this.channelIdValue}/messages/${this.rootMessageIdValue}/mark_read`,
        {
          method: "POST",
          headers: {
            "X-CSRF-Token": getCSRFToken(),
            Accept: "application/json",
          },
        }
      );
    } catch (e) {
      // ignore
    }
  }

  updateUrlToThread() {
    const desiredPath = `/channels/${this.channelIdValue}/threads/${this.rootMessageIdValue}`;
    if (window.location.pathname !== desiredPath) {
      history.pushState({}, "", desiredPath);
    }
  }

  updateUrlToChannel() {
    const desiredPath = `/channels/${this.channelIdValue}`;
    if (window.location.pathname !== desiredPath) {
      history.pushState({}, "", desiredPath);
    }
  }

  setupEditorShortcuts() {
    const panelRoot =
      this.panel || document.querySelector('[data-thread-panel-root="true"]');
    if (!panelRoot) return;
    const editorEl = panelRoot.querySelector("trix-editor");
    if (!editorEl) return;

    if (!this._onThreadEditorKeydown) {
      this._onThreadEditorKeydown = (e) => {
        // Submit on Enter (without Shift)
        if (e.key === "Enter" && !e.shiftKey) {
          // Don't submit if mention autocomplete dropdown is open
          // Check both the dropdown visibility and the editor's active marker
          const mentionDropdown = document.querySelector(
            '[data-mention-autocomplete-target="dropdown"]'
          );
          const isAutocompleteActive = editorEl.hasAttribute(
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
          const form = panelRoot.querySelector("form");
          if (form) {
            const evt = new Event("submit", {
              bubbles: true,
              cancelable: true,
            });
            form.dispatchEvent(evt);
          }
        }
        // Shift+Enter: create new list item if in a list, otherwise allow newline
        else if (e.key === "Enter" && e.shiftKey) {
          const editor = editorEl.editor;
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

    editorEl.addEventListener("keydown", this._onThreadEditorKeydown);
  }

  initializeResizablePanel() {
    const panel =
      this.panel || document.querySelector('[data-thread-panel-root="true"]');
    if (!panel) return;

    // Always start with a standard default width (384px = w-96)
    // Don't rely on offsetWidth as it may reflect content width
    // Store width as instance property so it persists
    if (!this.panelWidth) {
      this.panelWidth = DEFAULT_WIDTH;
    }
    this.applyLayoutWidth(this.panelWidth);

    // Setup drag handle
    const handle = panel.querySelector("[data-thread-panel-resizer]");
    if (!handle) return;

    // Ensure handle is interactive
    handle.style.pointerEvents = "auto";
    handle.style.userSelect = "none";

    let startX = 0;
    let startWidth = this.panelWidth;

    const onMouseMove = (e) => {
      e.preventDefault();
      const delta = startX - e.clientX;
      const newWidth = Math.max(
        MIN_WIDTH,
        Math.min(MAX_WIDTH, startWidth + delta)
      );
      this.panelWidth = newWidth;
      this.applyLayoutWidth(this.panelWidth);
    };

    const onMouseUp = () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    handle.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      startX = e.clientX;
      startWidth = this.panelWidth;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    });
  }

  applyLayoutWidth(widthPx) {
    const panel =
      this.panel || document.querySelector('[data-thread-panel-root="true"]');
    if (panel) {
      // Set width to control current size (explicit width prevents content expansion)
      panel.style.width = `${widthPx}px`;
      // Set maxWidth to maximum resizable width to allow resizer to expand
      panel.style.maxWidth = `${MAX_WIDTH}px`;
      // Set minWidth to minimum resizable width to allow resizer to shrink
      panel.style.minWidth = `${MIN_WIDTH}px`;
      // Ensure content doesn't overflow horizontally
      panel.style.overflowX = "hidden";
      // Ensure box-sizing so width includes padding/borders
      panel.style.boxSizing = "border-box";
    }
    const messages = document.getElementById("messages");
    if (messages) messages.style.marginRight = `${widthPx}px`;
  }

  // Ensure the Trix editor receives focus after open
  focusEditorSoon() {
    const tryFocus = () => {
      const panelRoot =
        this.panel || document.querySelector('[data-thread-panel-root="true"]');
      if (!panelRoot) return;
      const editorEl = panelRoot.querySelector("trix-editor");
      if (editorEl) {
        // Use requestAnimationFrame to wait for Trix to initialize
        requestAnimationFrame(() => {
          try {
            editorEl.focus();
            // Place caret at end
            if (editorEl.editor) {
              const doc = editorEl.editor.getDocument();
              editorEl.editor.setSelectedRange([
                doc.getLength(),
                doc.getLength(),
              ]);
            }
          } catch (_) {}
        });
      }
    };
    // Try after mount and again soon to be safe
    requestAnimationFrame(tryFocus);
    setTimeout(tryFocus, 50);
  }

  addHighlight() {
    if (!this.hasRootMessageIdValue) return;
    const messageElement = document.querySelector(
      `[data-message-id="${this.rootMessageIdValue}"]`
    );
    if (messageElement) {
      messageElement.classList.add("bg-gray-200");
      messageElement.setAttribute("data-thread-highlight", "true");
    }
  }

  removeHighlight() {
    if (!this.hasRootMessageIdValue) return;
    const messageElement = document.querySelector(
      `[data-message-id="${this.rootMessageIdValue}"]`
    );
    if (messageElement) {
      messageElement.classList.remove("bg-gray-200");
      messageElement.removeAttribute("data-thread-highlight");
    }
  }

  updateRootMessageContextMenu(rootMessageId, isMuted) {
    // Find the root message element in the main channel view
    const rootMessageElement = document.querySelector(
      `[data-message-id="${rootMessageId}"]`
    );
    if (!rootMessageElement) return;

    // Find the mute controller button in the context menu
    const muteButton = rootMessageElement.querySelector(
      '[data-controller*="mute"]'
    );
    if (!muteButton) return;

    // Get the mute controller instance
    const muteController =
      this.application.getControllerForElementAndIdentifier(muteButton, "mute");
    if (muteController) {
      // Update the muted value, which will trigger icon visibility update
      muteController.mutedValue = isMuted;
    }
  }

  scrollThreadToBottom() {
    if (!this.hasRepliesTarget) return;
    const container = this.repliesTarget;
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
}
