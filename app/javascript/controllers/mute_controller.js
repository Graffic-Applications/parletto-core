import { Controller } from "@hotwired/stimulus";
import { getCSRFToken } from "utils/csrf_token";

// Handles mute/unmute toggle for channels and threads
export default class extends Controller {
  static values = {
    url: String,
    muted: Boolean,
  };

  static targets = ["bellIcon", "bellOffIcon", "label"];

  connect() {
    this.updateIconVisibility();
  }

  mutedValueChanged() {
    // Update icon visibility when muted value changes
    this.updateIconVisibility();
    // Update tooltip content if global-tooltip controller is present
    this.updateTooltipContent();
  }

  toggle(event) {
    if (event) event.preventDefault();

    fetch(this.urlValue, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": getCSRFToken(),
        Accept: "application/json",
      },
      credentials: "same-origin",
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("Failed to toggle mute");
        }
        return response.json();
      })
      .then((data) => {
        this.mutedValue = data.muted;
      })
      .catch((error) => {
        console.error("Error toggling mute:", error);
      });
  }

  updateIconVisibility() {
    const isMuted = this.mutedValue;

    // Show/hide icons based on mute state
    if (this.hasBellIconTarget) {
      this.bellIconTarget.classList.toggle("hidden", isMuted);
    }
    if (this.hasBellOffIconTarget) {
      this.bellOffIconTarget.classList.toggle("hidden", !isMuted);
    }

    // Update label text if present
    if (this.hasLabelTarget) {
      const isChannel = this.urlValue.includes("/toggle_mute");
      const labelText = isChannel
        ? isMuted
          ? "Channel Notifications Off"
          : "Channel Notifications On"
        : isMuted
        ? "Thread Notifications Off"
        : "Thread Notifications On";
      this.labelTarget.textContent = labelText;
    }
  }

  updateTooltipContent() {
    // Check if this element also has global-tooltip controller
    const hasTooltip =
      this.element.dataset.controller?.includes("global-tooltip");
    if (!hasTooltip) return;

    const isMuted = this.mutedValue;
    // Determine tooltip text based on context (channel or thread)
    const isChannel = this.urlValue.includes("/toggle_mute");
    const tooltipText = isChannel
      ? isMuted
        ? "Channel Notifications Off"
        : "Channel Notifications On"
      : isMuted
      ? "Thread Notifications Off"
      : "Thread Notifications On";

    // Update the data attribute
    this.element.setAttribute("data-global-tooltip-content-value", tooltipText);

    // If tooltip is currently visible, update its content immediately
    try {
      // Get the global-tooltip controller instance
      const controllers = this.application.controllers;
      let tooltipController = null;

      for (const controller of controllers) {
        if (
          controller.identifier === "global-tooltip" &&
          controller.element === this.element
        ) {
          tooltipController = controller;
          break;
        }
      }

      if (
        tooltipController &&
        tooltipController.isVisible &&
        tooltipController.tooltip
      ) {
        tooltipController.tooltip.innerHTML = tooltipText;
        // Update the contentValue so it stays in sync
        tooltipController.contentValue = tooltipText;
        // Reposition in case content size changed
        if (tooltipController.positionTooltip) {
          const fakeEvent = { currentTarget: this.element };
          tooltipController.positionTooltip(fakeEvent);
        }
      }
    } catch (e) {
      // Tooltip controller might not be available, that's okay
    }
  }
}
