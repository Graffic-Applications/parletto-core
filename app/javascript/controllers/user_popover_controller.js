import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static values = {
    userName: String,
    userPhotoUrl: String,
    userDescription: String,
    userId: Number,
    currentUserId: Number,
    position: { type: String, default: "right" },
  };

  connect() {
    this.popover = null;
    this.isVisible = false;
    this.hideTimeout = null;
  }

  disconnect() {
    this.hide();
  }

  show(event) {
    if (this.isVisible) return;

    // Clear any pending hide timeout
    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
      this.hideTimeout = null;
    }

    // Guard against missing event
    if (!event) {
      return;
    }

    this.isVisible = true;
    this.createPopover(event);
  }

  hide() {
    if (!this.isVisible) return;

    this.isVisible = false;
    this.removePopover();
  }

  hideDelayed() {
    // Add a small delay before hiding to allow moving mouse to popover
    this.hideTimeout = setTimeout(() => {
      this.hide();
    }, 100);
  }

  cancelHide() {
    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
      this.hideTimeout = null;
    }
  }

  createPopover(event) {
    // Guard against missing event
    if (!event) {
      return;
    }

    // Remove any existing popover
    this.removePopover();

    // Create popover element
    this.popover = document.createElement("div");
    this.popover.className = "user-popover";

    // Build popover content
    let photoHtml = "";
    if (this.userPhotoUrlValue && this.userPhotoUrlValue.trim() !== "") {
      photoHtml = `<img src="${this.escapeHtml(
        this.userPhotoUrlValue
      )}" alt="${this.escapeHtml(
        this.userNameValue
      )}" class="w-20 h-20 rounded-full object-cover shrink-0">`;
    } else {
      const initial = this.userNameValue
        ? this.userNameValue.charAt(0).toUpperCase()
        : "?";
      photoHtml = `<div class="w-20 h-20 rounded-full bg-teal-600 text-white flex items-center justify-center font-semibold text-2xl">${this.escapeHtml(
        initial
      )}</div>`;
    }

    const descriptionHtml = `<p class="text-sm text-gray-600 mt-1 line-clamp-3">${
      this.escapeHtml(this.userDescriptionValue) || "No description"
    }</p>`;

    // Only show Message button if userId is different from currentUserId
    const showMessageButton =
      this.userIdValue &&
      this.currentUserIdValue &&
      this.userIdValue !== this.currentUserIdValue;

    this.popover.innerHTML = `
      <div class="flex flex-row gap-4 p-4 min-w-[200px] max-w-[280px]">
        ${photoHtml}
        <div class="flex-1">
          <h3 class="text-base font-semibold text-gray-900">${this.escapeHtml(
            this.userNameValue
          )}</h3>
          ${descriptionHtml}
          ${
            showMessageButton
              ? `<button 
                type="button" 
                class="mt-3 w-full bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium py-2 px-4 rounded-md transition-colors"
              >
                Message
              </button>`
              : ""
          }
        </div>
      </div>
    `;

    // Attach event listener to message button if it exists
    if (showMessageButton) {
      const messageButton = this.popover.querySelector("button");
      if (messageButton) {
        messageButton.addEventListener("click", (e) => this.openDM(e));
      }
    }

    this.popover.style.cssText = `
      position: fixed;
      z-index: 10000;
      background: white;
      border-radius: 8px;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
      border: 1px solid #e5e7eb;
      pointer-events: auto;
      opacity: 0;
      transition: opacity 0.15s ease, transform 0.15s ease;
      transform: scale(0.95);
    `;

    // Add mouse events to popover to keep it visible
    this.popover.addEventListener("mouseenter", () => this.cancelHide());
    this.popover.addEventListener("mouseleave", () => this.hideDelayed());

    // Add to body
    document.body.appendChild(this.popover);

    // Capture the trigger element before requestAnimationFrame (event.currentTarget becomes null)
    const triggerElement = event.currentTarget;

    // Position the popover - use requestAnimationFrame to ensure dimensions are calculated
    requestAnimationFrame(() => {
      if (this.popover && this.isVisible && triggerElement) {
        this.positionPopover(triggerElement);
        // Fade in after positioning
        this.popover.style.opacity = "1";
        this.popover.style.transform = "scale(1)";
      }
    });
  }

  positionPopover(triggerElement) {
    // Guard against missing trigger element
    if (!triggerElement) {
      return;
    }

    // Guard against missing popover
    if (!this.popover) {
      return;
    }

    const triggerRect = triggerElement.getBoundingClientRect();
    const popoverRect = this.popover.getBoundingClientRect();

    let left, top;

    if (this.positionValue === "right") {
      left = triggerRect.right + 12;
      top = triggerRect.top + triggerRect.height / 2 - popoverRect.height / 2;
    } else if (this.positionValue === "left") {
      left = triggerRect.left - popoverRect.width - 12;
      top = triggerRect.top + triggerRect.height / 2 - popoverRect.height / 2;
    } else if (this.positionValue === "top") {
      left = triggerRect.left + triggerRect.width / 2 - popoverRect.width / 2;
      top = triggerRect.top - popoverRect.height - 12;
    } else {
      // bottom
      left = triggerRect.left + triggerRect.width / 2 - popoverRect.width / 2;
      top = triggerRect.bottom + 12;
    }

    // Ensure popover stays within viewport
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const margin = 12;

    // Adjust horizontal position
    if (left < margin) {
      left = margin;
    } else if (left + popoverRect.width > viewportWidth - margin) {
      left = viewportWidth - popoverRect.width - margin;
    }

    // Adjust vertical position
    if (top < margin) {
      top = margin;
    } else if (top + popoverRect.height > viewportHeight - margin) {
      top = viewportHeight - popoverRect.height - margin;
    }

    // Final check before setting style
    if (this.popover) {
      this.popover.style.left = `${left}px`;
      this.popover.style.top = `${top}px`;
    }
  }

  removePopover() {
    if (this.popover) {
      // Fade out before removing
      if (this.popover.style) {
        this.popover.style.opacity = "0";
        this.popover.style.transform = "scale(0.95)";
      }

      setTimeout(() => {
        if (this.popover) {
          this.popover.remove();
          this.popover = null;
        }
      }, 150);
    }
  }

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  async openDM(event) {
    if (!this.userIdValue) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    // Cancel any pending hide timeout
    this.cancelHide();

    // Disable button during request
    const button = event.target;
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = "Opening...";

    try {
      // First check if a DM already exists
      const checkParams = new URLSearchParams([
        ["member_ids[]", this.userIdValue],
      ]);
      const checkResponse = await fetch(`/dms/check_existing?${checkParams}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
      });

      const checkData = await checkResponse.json();

      if (checkData.exists && checkData.channel_id) {
        // Navigate to existing DM
        window.location.href = `/channels/${checkData.channel_id}`;
      } else {
        // Create new DM
        const createResponse = await fetch("/dms", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
            "X-CSRF-Token": document
              .querySelector('meta[name="csrf-token"]')
              ?.getAttribute("content"),
          },
          credentials: "same-origin",
          body: JSON.stringify({
            member_ids: [this.userIdValue],
          }),
        });

        const createData = await createResponse.json();

        if (createData.success && createData.redirect_url) {
          window.location.href = createData.redirect_url;
        } else {
          throw new Error("Failed to create DM");
        }
      }
    } catch (error) {
      console.error("Error opening DM:", error);
      button.disabled = false;
      button.textContent = originalText;
      alert("Failed to open direct message. Please try again.");
    }
  }
}
