import { Controller } from "@hotwired/stimulus";
import { updateReactionsDisplay } from "utils/reaction_updater";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Controller {
  static targets = ["pickerContainer", "button"];
  static values = {
    messageId: Number,
    channelId: Number,
  };

  picker = null;
  eventListenersSetup = false;

  connect() {
    // Mark as initialized to prevent duplicates
    if (this.element.dataset.emojiPickerInitialized === "true") {
      return;
    }
    this.element.dataset.emojiPickerInitialized = "true";

    // Initialize picker after a short delay to ensure DOM is ready
    setTimeout(() => {
      this.initializePicker();
      this.setupEventListeners();
    }, 0);
  }

  disconnect() {
    this.cleanupEventListeners();
  }

  setupEventListeners() {
    if (this.eventListenersSetup) return;
    this.eventListenersSetup = true;

    this.outsideClickHandler = this.handleOutsideClick.bind(this);
    document.addEventListener("click", this.outsideClickHandler);

    this.keydownHandler = this.handleKeydown.bind(this);
    document.addEventListener("keydown", this.keydownHandler);
  }

  cleanupEventListeners() {
    if (this.outsideClickHandler) {
      document.removeEventListener("click", this.outsideClickHandler);
    }
    if (this.keydownHandler) {
      document.removeEventListener("keydown", this.keydownHandler);
    }
  }

  handleOutsideClick(event) {
    if (!this.pickerContainerTarget) return;

    const isClickInside =
      this.pickerContainerTarget.contains(event.target) ||
      (this.hasButtonTarget && this.buttonTarget.contains(event.target));

    if (
      !isClickInside &&
      !this.pickerContainerTarget.classList.contains("hidden")
    ) {
      this.close();
    }
  }

  handleKeydown(event) {
    if (
      event.key === "Escape" &&
      !this.pickerContainerTarget.classList.contains("hidden")
    ) {
      this.close();
    }
  }

  async initializePicker() {
    if (!this.hasPickerContainerTarget) return;
    if (this.picker) return;

    try {
      // Dynamic import of emoji-mart from CDN
      const emojiMart = await import("emoji-mart");

      // Note: The CDN version of emoji-mart typically includes data, so we don't need to fetch it separately
      // If needed, the data can be loaded from: https://cdn.jsdelivr.net/npm/@emoji-mart/data/dist/data.json
      // But since the picker works without it, we'll skip the extra fetch

      const isDarkMode = document.documentElement.classList.contains("dark");
      const theme = isDarkMode ? "dark" : "light";

      // Create picker with configuration
      // The CDN build should include all necessary data
      const pickerOptions = {
        onEmojiSelect: this.onEmojiSelect.bind(this),
        emojiButtonColors: "#0d9488",
        emojiVersion: 15,
        previewPosition: "none",
        width: 380,
        theme: theme,
      };

      // Try different ways emoji-mart might be exposed from CDN
      let PickerClass;
      if (emojiMart.EmojiMart && emojiMart.EmojiMart.Picker) {
        PickerClass = emojiMart.EmojiMart.Picker;
      } else if (emojiMart.Picker) {
        PickerClass = emojiMart.Picker;
      } else if (window.EmojiMart && window.EmojiMart.Picker) {
        PickerClass = window.EmojiMart.Picker;
      } else if (window.Picker) {
        PickerClass = window.Picker;
      } else {
        console.error(
          "EmojiMart Picker not found. Available:",
          Object.keys(emojiMart)
        );
        return;
      }

      this.picker = new PickerClass(pickerOptions);
      this.pickerContainerTarget.innerHTML = "";
      this.pickerContainerTarget.appendChild(this.picker);
    } catch (error) {
      console.error("Error initializing emoji picker:", error);
      // Fallback: show a simple message
      this.pickerContainerTarget.innerHTML =
        '<div class="p-2 text-sm text-gray-500">Emoji picker unavailable. Please refresh the page.</div>';
    }
  }

  onEmojiSelect(emoji) {
    const emojiChar = emoji.native || emoji.emoji || emoji.id;
    this.addReaction(emojiChar);
    this.close();
  }

  async addReaction(emoji) {
    const messageId = this.messageIdValue;
    const channelId = this.channelIdValue;

    try {
      const response = await fetch(
        `/channels/${channelId}/messages/${messageId}/reactions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": getCSRFToken(),
            Accept: "application/json",
          },
          body: JSON.stringify({ emoji: emoji }),
        }
      );

      const data = await response.json();

      if (data.success) {
        // Update the reactions display
        updateReactionsDisplay(messageId, data.reactions_html);
      } else {
        console.error("Failed to add reaction:", data.error);
      }
    } catch (error) {
      console.error("Error adding reaction:", error);
    }
  }

  toggle(event) {
    event.preventDefault();
    event.stopPropagation();

    if (this.pickerContainerTarget.classList.contains("hidden")) {
      this.open();
    } else {
      this.close();
    }
  }

  open() {
    if (!this.pickerContainerTarget) return;

    if (!this.picker) {
      this.initializePicker().then(() => {
        this.pickerContainerTarget.classList.remove("hidden");
        this.adjustPosition();
        this.keepContextMenuVisible(true);
        this.setupPickerEventBlocking();
        // Small delay to ensure picker is visible before focusing
        setTimeout(() => {
          this.focusSearchField();
        }, 10);
      });
    } else {
      this.pickerContainerTarget.classList.remove("hidden");
      this.adjustPosition();
      this.keepContextMenuVisible(true);
      this.setupPickerEventBlocking();
      // Small delay to ensure picker is visible before focusing
      setTimeout(() => {
        this.focusSearchField();
      }, 10);
    }
  }

  adjustPosition() {
    if (!this.pickerContainerTarget || !this.hasButtonTarget) return;

    const picker = this.pickerContainerTarget;
    const button = this.buttonTarget;

    // Reset any previous adjustments
    picker.style.right = "";
    picker.style.left = "";
    picker.style.top = "";
    picker.style.bottom = "";
    picker.style.marginTop = "";
    picker.style.marginBottom = "";
    picker.style.transform = "";

    // Set default positioning (right-aligned with button)
    picker.style.right = "0";
    picker.style.left = "auto";
    picker.style.top = "100%";
    picker.style.marginTop = "0.5rem";

    // Temporarily show picker to measure it (if hidden)
    const wasHidden = picker.classList.contains("hidden");
    if (wasHidden) {
      picker.classList.remove("hidden");
      picker.style.visibility = "hidden";
    }

    // Use requestAnimationFrame to ensure layout is calculated
    // May need multiple frames if picker is still initializing
    const checkPosition = () => {
      const buttonRect = button.getBoundingClientRect();
      const pickerRect = picker.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      // If picker has no dimensions yet, wait a bit longer
      if (pickerRect.width === 0 && pickerRect.height === 0) {
        requestAnimationFrame(checkPosition);
        return;
      }

      // Check horizontal overflow
      if (pickerRect.right > viewportWidth) {
        // Would overflow on right, shift left
        const overflow = pickerRect.right - viewportWidth;
        picker.style.transform = `translateX(-${overflow}px)`;
      } else if (pickerRect.left < 0) {
        // Would overflow on left, shift right
        const overflow = Math.abs(pickerRect.left);
        picker.style.transform = `translateX(${overflow}px)`;
      }

      // Check vertical overflow
      if (pickerRect.bottom > viewportHeight) {
        // Would overflow on bottom, show above instead
        picker.style.top = "auto";
        picker.style.bottom = "100%";
        picker.style.marginTop = "";
        picker.style.marginBottom = "0.5rem";
      }

      // Restore visibility (was only hidden temporarily for measurement)
      picker.style.visibility = "";
    };

    requestAnimationFrame(checkPosition);
  }

  close() {
    if (this.pickerContainerTarget) {
      this.pickerContainerTarget.classList.add("hidden");
      this.keepContextMenuVisible(false);
      this.removePickerEventBlocking();
    }
  }

  keepContextMenuVisible(keepVisible) {
    // Find the message element (has data-message-id)
    const messageElement = this.element.closest("[data-message-id]");
    if (messageElement) {
      if (keepVisible) {
        messageElement.classList.add("picker-open");
        // Check if we're in a thread panel or the main messages container
        const threadPanelElement = messageElement.closest(
          '[data-controller*="thread-panel"]'
        );
        const isInThreadPanel = !!threadPanelElement;
        const messagesContainer = isInThreadPanel
          ? threadPanelElement
          : document.getElementById("messages");

        if (messagesContainer) {
          if (isInThreadPanel) {
            threadPanelElement.classList.add("picker-active");
          } else {
            messagesContainer.classList.add("picker-active");
          }

          // If in thread panel, get all messages including root and replies
          // Otherwise, just get messages from the container
          let allMessages;
          if (isInThreadPanel) {
            // Get all messages in the thread panel (both root and replies)
            allMessages = threadPanelElement.querySelectorAll(
              "[data-message-id]:not(.picker-open)"
            );
          } else {
            allMessages = messagesContainer.querySelectorAll(
              "[data-message-id]:not(.picker-open)"
            );
          }

          // Force all other messages to not respond to hover
          allMessages.forEach((msg) => {
            // Add a class that we can use to force-disable hover
            msg.classList.add("picker-blocked");
            // Force pointer-events via inline style for maximum reliability
            msg.style.pointerEvents = "none";
            // Also block context menus within this message
            // Target the context menu container (has group-hover:opacity-100 and absolute positioning)
            const contextMenus = msg.querySelectorAll(
              'span[class*="group-hover"][class*="absolute"]'
            );
            contextMenus.forEach((menu) => {
              menu.style.pointerEvents = "none";
              // Also ensure the inner menu span is blocked
              const innerMenu = menu.querySelector(
                'span[class*="pointer-events-auto"]'
              );
              if (innerMenu) {
                innerMenu.style.pointerEvents = "none";
              }
            });
          });
        }
      } else {
        messageElement.classList.remove("picker-open");
        // Check if we're in a thread panel or the main messages container
        const threadPanelElement = messageElement.closest(
          '[data-controller*="thread-panel"]'
        );
        const isInThreadPanel = !!threadPanelElement;
        const messagesContainer = isInThreadPanel
          ? threadPanelElement
          : document.getElementById("messages");

        if (messagesContainer) {
          // Remove class from container
          if (isInThreadPanel) {
            threadPanelElement.classList.remove("picker-active");
          } else {
            messagesContainer.classList.remove("picker-active");
          }

          // If in thread panel, get all messages including root and replies
          // Otherwise, just get messages from the container
          let allMessages;
          if (isInThreadPanel) {
            allMessages = threadPanelElement.querySelectorAll(
              "[data-message-id].picker-blocked"
            );
          } else {
            allMessages = messagesContainer.querySelectorAll(
              "[data-message-id].picker-blocked"
            );
          }

          // Remove the blocking from all messages
          allMessages.forEach((msg) => {
            msg.classList.remove("picker-blocked");
            msg.style.pointerEvents = "";
            // Restore context menus
            const contextMenus = msg.querySelectorAll(
              'span[class*="group-hover"][class*="absolute"]'
            );
            contextMenus.forEach((menu) => {
              menu.style.pointerEvents = "";
              // Restore the inner menu span
              const innerMenu = menu.querySelector(
                'span[class*="pointer-events-auto"]'
              );
              if (innerMenu) {
                innerMenu.style.pointerEvents = "";
              }
            });
          });
        }
      }
    }
  }

  stopPropagation(event) {
    // Stop event propagation to prevent hover effects on messages behind the picker
    event.stopPropagation();
  }

  setupPickerEventBlocking() {
    if (!this.pickerContainerTarget) return;

    // Ensure pointer events are enabled on the picker container
    this.pickerContainerTarget.style.pointerEvents = "auto";

    // Stop propagation for all mouse events on the picker and its children
    const stopAllEvents = (e) => {
      e.stopPropagation();
    };

    // Store handlers for cleanup
    if (!this.pickerEventHandlers) {
      this.pickerEventHandlers = {
        mouseenter: stopAllEvents,
        mouseleave: stopAllEvents,
        mouseover: stopAllEvents,
        mouseout: stopAllEvents,
      };

      // Add event listeners to the picker container
      Object.keys(this.pickerEventHandlers).forEach((eventType) => {
        this.pickerContainerTarget.addEventListener(
          eventType,
          this.pickerEventHandlers[eventType],
          true // Use capture phase to catch events before they bubble
        );
      });

      // Also add listeners to the picker element itself (emoji-mart instance)
      if (this.picker && this.picker.element) {
        Object.keys(this.pickerEventHandlers).forEach((eventType) => {
          this.picker.element.addEventListener(
            eventType,
            this.pickerEventHandlers[eventType],
            true
          );
        });
      }
    }
  }

  removePickerEventBlocking() {
    if (!this.pickerEventHandlers || !this.pickerContainerTarget) return;

    // Remove event listeners
    Object.keys(this.pickerEventHandlers).forEach((eventType) => {
      this.pickerContainerTarget.removeEventListener(
        eventType,
        this.pickerEventHandlers[eventType],
        true
      );

      if (this.picker && this.picker.element) {
        this.picker.element.removeEventListener(
          eventType,
          this.pickerEventHandlers[eventType],
          true
        );
      }
    });

    this.pickerEventHandlers = null;
  }

  focusSearchField() {
    if (!this.pickerContainerTarget) return;

    // Function to find and focus the search input
    const findAndFocusInput = () => {
      // First, try to find input in the picker container
      const selectors = [
        'input[type="search"]',
        'input[placeholder*="Search"]',
        'input[placeholder*="search"]',
        'input[aria-label*="Search"]',
        'input[aria-label*="search"]',
        'input[data-testid*="search"]',
        'input[data-testid*="Search"]',
      ];

      let searchInput = null;
      for (const selector of selectors) {
        searchInput = this.pickerContainerTarget.querySelector(selector);
        if (searchInput) break;
      }

      // If no specific search input found, try finding any input in the picker
      // (emoji-mart usually has the search input as the first input)
      if (!searchInput) {
        const allInputs = this.pickerContainerTarget.querySelectorAll("input");
        if (allInputs.length > 0) {
          searchInput = allInputs[0];
        }
      }

      // Also check if the picker instance has a reference to the input
      if (!searchInput && this.picker) {
        // Try accessing picker's internal structure
        if (this.picker.shadowRoot) {
          // If it's a web component with shadow DOM
          for (const selector of selectors) {
            searchInput = this.picker.shadowRoot.querySelector(selector);
            if (searchInput) break;
          }
        }
        // Try accessing picker.element if it exists
        if (!searchInput && this.picker.element) {
          for (const selector of selectors) {
            searchInput = this.picker.element.querySelector(selector);
            if (searchInput) break;
          }
        }
      }

      if (searchInput) {
        // Check if input is actually focusable (not disabled, not hidden, etc.)
        const isFocusable =
          !searchInput.disabled &&
          !searchInput.hidden &&
          searchInput.offsetParent !== null &&
          searchInput.tabIndex !== -1;

        if (!isFocusable && searchInput.tabIndex === -1) {
          // If tabIndex is -1, temporarily set it to 0 to make it focusable
          searchInput.tabIndex = 0;
        }

        // Try to focus the input
        try {
          searchInput.focus();
          // Use requestAnimationFrame to ensure focus happens after any pending renders
          requestAnimationFrame(() => {
            if (document.activeElement !== searchInput) {
              searchInput.focus();
            }
          });
          // Verify it actually got focus
          if (document.activeElement === searchInput) {
            return true;
          }
        } catch (e) {
          console.warn("Could not focus emoji picker search input:", e);
        }
      }
      return false;
    };

    // Try immediately
    if (findAndFocusInput()) return;

    // Use MutationObserver to wait for the input to appear
    const observer = new MutationObserver((mutations, obs) => {
      if (findAndFocusInput()) {
        obs.disconnect();
      }
    });

    // Start observing
    observer.observe(this.pickerContainerTarget, {
      childList: true,
      subtree: true,
    });

    // Also try with increasing delays as fallback
    const attempts = [100, 200, 300, 500];
    attempts.forEach((delay) => {
      setTimeout(() => {
        if (findAndFocusInput()) {
          observer.disconnect();
        }
      }, delay);
    });

    // Clean up observer after a reasonable time
    setTimeout(() => {
      observer.disconnect();
    }, 1000);
  }
}
