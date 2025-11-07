import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["trigger"];
  static values = {
    content: String,
    position: { type: String, default: "right" },
  };

  connect() {
    this.tooltip = null;
    this.isVisible = false;
  }

  disconnect() {
    this.hide();
  }

  show(event) {
    if (this.isVisible) return;

    // Guard against missing event
    if (!event) {
      return;
    }

    this.isVisible = true;
    this.createTooltip(event);
  }

  hide() {
    if (!this.isVisible) return;

    this.isVisible = false;
    this.removeTooltip();
  }

  createTooltip(event) {
    // Guard against missing event
    if (!event) {
      return;
    }

    // Remove any existing tooltip
    this.removeTooltip();

    // Create tooltip element
    this.tooltip = document.createElement("div");
    this.tooltip.className = "global-tooltip";
    this.tooltip.innerHTML = this.contentValue;
    this.tooltip.style.cssText = `
      position: fixed;
      z-index: 9999;
      background: #1f2937;
      color: white;
      font-size: 12px;
      padding: 4px 8px;
      border-radius: 4px;
      white-space: nowrap;
      pointer-events: none;
      box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
      opacity: 0;
      transition: opacity 0.2s ease;
    `;

    // Add to body
    document.body.appendChild(this.tooltip);

    // Position the tooltip
    this.positionTooltip(event);

    // Fade in
    requestAnimationFrame(() => {
      // Check if tooltip still exists (might have been removed by hide() in the meantime)
      if (this.tooltip && this.isVisible) {
        this.tooltip.style.opacity = "1";
      }
    });
  }

  positionTooltip(event) {
    // Guard against missing event or currentTarget
    if (!event || !event.currentTarget) {
      return;
    }

    // Guard against missing tooltip
    if (!this.tooltip) {
      return;
    }

    const trigger = event.currentTarget;
    const triggerRect = trigger.getBoundingClientRect();
    const tooltipRect = this.tooltip.getBoundingClientRect();

    let left, top;

    if (this.positionValue === "right") {
      left = triggerRect.right + 8;
      top = triggerRect.top + triggerRect.height / 2 - tooltipRect.height / 2;
    } else if (this.positionValue === "left") {
      left = triggerRect.left - tooltipRect.width - 8;
      top = triggerRect.top + triggerRect.height / 2 - tooltipRect.height / 2;
    } else if (this.positionValue === "top") {
      left = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2;
      top = triggerRect.top - tooltipRect.height - 8;
    } else {
      // bottom
      left = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2;
      top = triggerRect.bottom + 8;
    }

    // Ensure tooltip stays within viewport
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const margin = 8;

    // Adjust horizontal position
    if (left < margin) {
      left = margin;
    } else if (left + tooltipRect.width > viewportWidth - margin) {
      left = viewportWidth - tooltipRect.width - margin;
    }

    // Adjust vertical position
    if (top < margin) {
      top = margin;
    } else if (top + tooltipRect.height > viewportHeight - margin) {
      top = viewportHeight - tooltipRect.height - margin;
    }

    // Final check before setting style
    if (this.tooltip) {
      this.tooltip.style.left = `${left}px`;
      this.tooltip.style.top = `${top}px`;
    }
  }

  removeTooltip() {
    if (this.tooltip) {
      this.tooltip.remove();
      this.tooltip = null;
    }
  }
}
