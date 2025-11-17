import { Controller } from "@hotwired/stimulus";
import { createConsumer } from "actioncable";
import { getStrategyForType } from "utils/notifications/strategies";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Controller {
  static targets = ["unreadBadge", "organizationBadge"];
  static values = { userId: Number };

  connect() {
    // Prevent multiple connections
    if (this.subscription) {
      return;
    }

    this.consumer = createConsumer();
    this.subscription = this.consumer.subscriptions.create(
      {
        channel: "NotificationsChannel",
      },
      {
        connected: () => {
          console.log("=== NOTIFICATIONS WEBSOCKET CONNECTED SUCCESSFULLY ===");
          this.isConnected = true;
          // Dispatch a custom event on the document to notify other controllers
          document.dispatchEvent(
            new CustomEvent("notifications:connected", {
              detail: { controller: this },
            })
          );
        },
        disconnected: () => {
          console.log("=== NOTIFICATIONS WEBSOCKET DISCONNECTED ===");
          this.isConnected = false;
          // Attempt to reconnect after a short delay
          setTimeout(() => {
            if (!this.subscription) {
              console.log("=== ATTEMPTING TO RECONNECT ===");
              this.connect();
            }
          }, 1000);
        },
        rejected: () => {
          console.log("=== NOTIFICATIONS WEBSOCKET CONNECTION REJECTED ===");
          this.isConnected = false;
        },
        received: (data) => {
          this.handleNotification(data);
        },
      }
    );

    // Initialize unread counts state
    this.unreadCounts = {};
    this.organizationCounts = {};
    this.isConnected = false;
  }

  disconnect() {
    if (this.subscription) {
      this.subscription.unsubscribe();
    }
    if (this.consumer) {
      this.consumer.disconnect();
    }
  }

  handleNotification(data) {
    const StrategyClass = getStrategyForType(data.type);

    if (!StrategyClass) {
      console.error("Unknown notification type:", data.type);
      return;
    }

    // Create strategy instance with controller context
    const context = {
      application: this.application,
      subscription: this.subscription,
      unreadCounts: this.unreadCounts,
      organizationCounts: this.organizationCounts,
      updateThreadCount: this.updateThreadCount.bind(this),
      markThreadAsRead: this.markThreadAsRead.bind(this),
      updateUnreadBadge: this.updateUnreadBadge.bind(this),
      updateOrganizationBadges: this.updateOrganizationBadges.bind(this),
    };

    const strategy = new StrategyClass(context);
    strategy.handle(data);
  }

  updateUnreadBadge(channelId, count) {
    const badge = this.unreadBadgeTargets.find(
      (badge) => badge.dataset.channelId === channelId.toString()
    );

    if (badge) {
      if (count > 0) {
        badge.textContent = count > 99 ? "99+" : count.toString();
        badge.classList.remove("hidden");
        // Remove inline display:none style to ensure badge is visible
        badge.style.display = "";
      } else {
        badge.classList.add("hidden");
        // Set inline style to ensure badge is hidden
        badge.style.display = "none";
      }
    }
  }

  updateOrganizationBadges(organizationCounts) {
    // Update organizationCounts state
    this.organizationCounts = organizationCounts || {};

    // Update all organization badges
    this.organizationBadgeTargets.forEach((badge) => {
      const organizationId = badge.dataset.organizationId;
      if (!organizationId) return;

      const count = this.organizationCounts[organizationId] || 0;

      if (count > 0) {
        badge.textContent = count > 99 ? "99+" : count.toString();
        badge.classList.remove("hidden");
        badge.style.display = "";
      } else {
        badge.classList.add("hidden");
        badge.style.display = "none";
      }
    });
  }

  recalculateOrganizationCount(organizationId) {
    // Recalculate organization count from current unreadCounts
    // This requires knowing which channels belong to which organization
    // For now, we'll rely on the backend to send organization_counts
    // This method can be extended later if we add channel-to-organization mapping
    if (this.context && this.context.updateOrganizationBadges) {
      // If we have organization_counts in context, use those
      this.updateOrganizationBadges(this.organizationCounts);
    }
  }

  async markThreadAsRead(channelId, rootMessageId) {
    try {
      const csrfToken = getCSRFToken();
      if (!csrfToken) return;

      await fetch(
        `/channels/${channelId}/messages/${rootMessageId}/mark_read`,
        {
          method: "POST",
          headers: {
            "X-CSRF-Token": csrfToken,
            Accept: "application/json",
          },
        }
      );
    } catch (e) {
      // Silently ignore errors
      console.error("Failed to mark thread as read", e);
    }
  }

  updateThreadCount(rootMessageId, repliesCount, channelId) {
    // Find the message container - try both string and number matching
    const container =
      document.querySelector(`[data-message-id='${rootMessageId}']`) ||
      document.querySelector(`[data-message-id="${rootMessageId}"]`);

    if (!container) return;

    // Find or create the "View thread" container
    let threadLinkContainer = container.querySelector(
      "[data-thread-link-container]"
    );

    if (!threadLinkContainer) {
      // Create the container if it doesn't exist
      threadLinkContainer = document.createElement("div");
      threadLinkContainer.className = "mt-2 flex items-center gap-2 flex-wrap";
      threadLinkContainer.setAttribute("data-thread-link-container", "true");

      // Find the message-prose div to insert after
      const messageProse = container.querySelector(".message-prose");
      if (messageProse && messageProse.parentNode) {
        messageProse.parentNode.insertBefore(
          threadLinkContainer,
          messageProse.nextSibling
        );
      } else {
        // Fallback: append to the flex-1 container
        const flexContainer = container.querySelector(".flex-1");
        if (flexContainer) {
          flexContainer.appendChild(threadLinkContainer);
        } else {
          return; // Can't find where to insert
        }
      }
    }

    // Find or create the "View thread" button
    let btn = threadLinkContainer.querySelector(
      "button[data-controller*='thread-panel']"
    );

    if (!btn) {
      // Create the button if it doesn't exist
      btn = document.createElement("button");
      btn.className =
        "text-teal-700 hover:text-teal-800 text-xs font-medium inline-flex items-center gap-1 cursor-pointer";
      btn.setAttribute("data-controller", "thread-panel");
      btn.setAttribute("data-action", "click->thread-panel#open");
      btn.setAttribute("data-thread-panel-channel-id-value", channelId);
      btn.setAttribute(
        "data-thread-panel-root-message-id-value",
        rootMessageId
      );

      // Create icon matching lucide message-square-more
      const icon = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "svg"
      );
      icon.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      icon.setAttribute("width", "14");
      icon.setAttribute("height", "14");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("fill", "none");
      icon.setAttribute("stroke", "currentColor");
      icon.setAttribute("stroke-width", "2");
      icon.setAttribute("stroke-linecap", "round");
      icon.setAttribute("stroke-linejoin", "round");
      // message-square-more icon paths
      icon.innerHTML =
        '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path><path d="M8 10h.01"></path><path d="M12 10h.01"></path><path d="M16 10h.01"></path>';
      icon.style.width = "14px";
      icon.style.height = "14px";

      const textSpan = document.createElement("span");
      textSpan.textContent = `View thread (${repliesCount})`;

      btn.appendChild(icon);
      btn.appendChild(textSpan);

      // Insert the button at the beginning of the container (before reactions)
      const firstChild = threadLinkContainer.firstChild;
      if (firstChild) {
        threadLinkContainer.insertBefore(btn, firstChild);
      } else {
        threadLinkContainer.appendChild(btn);
      }
    } else {
      // Update existing button text
      const spans = btn.querySelectorAll("span");
      for (const span of spans) {
        if (span.textContent.includes("View thread")) {
          span.textContent = `View thread (${repliesCount})`;
          break;
        }
      }
    }
  }
}
