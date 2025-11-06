import { Controller } from "@hotwired/stimulus";
import { createConsumer } from "actioncable";

export default class extends Controller {
  static targets = ["unreadBadge"];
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
          console.log("=== RECEIVED NOTIFICATION ===", data);
          this.handleNotification(data);
        },
      }
    );

    // Initialize unread counts state
    this.unreadCounts = {};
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
    switch (data.type) {
      case "new_message":
        this.handleNewMessage(data);
        break;
      case "mention":
        this.handleMention(data);
        break;
      case "own_message":
        this.handleOwnMessage(data);
        break;
      case "thread_reply":
        this.handleThreadReply(data);
        break;
      case "own_thread_reply":
        this.handleThreadReply(data);
        break;
      case "thread_unread_counts":
        this.handleThreadUnreadCounts(data);
        break;
      case "new_channel":
        this.handleNewChannel(data);
        break;
      case "unread_counts":
        this.handleUnreadCounts(data);
        break;
      case "reaction_update":
        this.handleReactionUpdate(data);
        break;
      default:
        console.error("Unknown notification type:", data.type);
    }
  }

  handleNewMessage(data) {
    const currentChannelId = this.getCurrentChannelId();

    if (
      currentChannelId &&
      currentChannelId.toString() === data.channel_id.toString()
    ) {
      this.displayMessageInCurrentChannel(data);
    }
  }

  handleThreadReply(data) {
    const currentChannelId = this.getCurrentChannelId();
    if (
      !currentChannelId ||
      currentChannelId.toString() !== data.channel_id.toString()
    )
      return;

    // Update the thread count in the message if available
    if (data.replies_count !== undefined && data.root_message_id) {
      this.updateThreadCount(
        data.root_message_id,
        data.replies_count,
        data.channel_id
      );
    }

    // If thread panel for this root is open, append the reply
    const panel = document.querySelector(
      '[data-thread-panel-target="replies"]'
    );
    if (panel) {
      const temp = document.createElement("div");
      temp.innerHTML = data.message_html;
      const node = temp.firstElementChild;
      if (node) panel.appendChild(node);

      // If thread panel is open, automatically mark it as read
      const panelRoot = panel.closest('[data-thread-panel-root="true"]');
      if (panelRoot) {
        const rootMessageId = panelRoot.dataset.threadPanelRootMessageIdValue;
        if (rootMessageId === data.root_message_id?.toString()) {
          this.markThreadAsRead(data.channel_id, data.root_message_id);
        }
      }
    }
  }

  handleThreadUnreadCounts(data) {
    // Check if thread panel is currently open for this root message
    const panelRoot = document.querySelector('[data-thread-panel-root="true"]');
    if (panelRoot) {
      const openRootMessageId = panelRoot.dataset.threadPanelRootMessageIdValue;
      if (openRootMessageId === data.root_message_id?.toString()) {
        // Thread is currently open, don't show badge
        const rootId = data.root_message_id;
        const container = document.querySelector(
          `[data-message-id='${rootId}']`
        );
        if (container) {
          const threadLinkContainer = container.querySelector(".mt-2");
          if (threadLinkContainer) {
            const btn = threadLinkContainer.querySelector(
              "button[data-controller*='thread-panel']"
            );
            if (btn) {
              const badge = btn.querySelector("span.inline-flex.bg-teal-600");
              if (badge) {
                badge.classList.add("hidden");
                badge.style.display = "none";
              }
            }
          }
        }
        return;
      }
    }

    // Thread is not open, update badge normally
    const rootId = data.root_message_id;
    const unread = data.unread_count || 0;
    const container = document.querySelector(`[data-message-id='${rootId}']`);
    if (!container) return;

    // Find the "View thread" button specifically (not the hover menu button)
    // Look for the button inside the div.mt-2 container that contains "View thread" text
    const threadLinkContainer = container.querySelector(".mt-2");
    if (!threadLinkContainer) return;

    const btn = threadLinkContainer.querySelector(
      "button[data-controller*='thread-panel']"
    );
    if (!btn) return;

    // Find or create small badge span
    let badge = btn.querySelector("span.inline-flex.bg-teal-600");

    if (unread > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className =
          "ml-1 inline-flex items-center justify-center text-[10px] px-1.5 py-0.5 rounded-full bg-teal-600 text-white";
        btn.appendChild(badge);
      }
      badge.textContent = unread.toString();
      badge.classList.remove("hidden");
      badge.style.display = "";
    } else {
      // Hide badge when unread is 0
      if (badge) {
        badge.classList.add("hidden");
        badge.style.display = "none";
      }
    }
  }

  handleMention(data) {
    const currentChannelId = this.getCurrentChannelId();

    if (
      currentChannelId &&
      currentChannelId.toString() === data.channel_id.toString()
    ) {
      this.displayMessageInCurrentChannel(data);
    } else {
      // Show special mention notification
      this.showMentionNotification(data);
    }
  }

  handleOwnMessage(data) {
    this.displayMessageInCurrentChannel(data);
  }

  handleNewChannel(data) {
    // New channel created - could add to sidebar in the future
  }

  handleUnreadCounts(data) {
    // Initialize unread counts from server
    this.unreadCounts = data.counts || {};

    // Update all badges
    Object.entries(this.unreadCounts).forEach(([channelId, count]) => {
      this.updateUnreadBadge(channelId, count);
    });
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

  getCurrentChannelId() {
    // Try to find the current channel ID from the chat room controller
    const chatRoomElement = document.querySelector(
      '[data-controller*="chat-room"]'
    );

    if (chatRoomElement) {
      const chatRoomController =
        this.application.getControllerForElementAndIdentifier(
          chatRoomElement,
          "chat-room"
        );
      if (chatRoomController && chatRoomController.chatRoomIdValue) {
        return chatRoomController.chatRoomIdValue;
      }
    }

    // Fallback: try to extract from URL
    const pathMatch = window.location.pathname.match(/\/channels\/(\d+)/);
    const channelId = pathMatch ? parseInt(pathMatch[1]) : null;
    return channelId;
  }

  displayMessageInCurrentChannel(data) {
    // Find the message-list controller to display the message
    const messageListElement = document.querySelector(
      '[data-controller*="message-list"]'
    );

    const messageListController = messageListElement
      ? this.application.getControllerForElementAndIdentifier(
          messageListElement,
          "message-list"
        )
      : null;

    // Also find chat-room controller for backward compatibility methods
    const chatRoomElement = document.querySelector(
      '[data-controller*="chat-room"]'
    );

    const chatRoomController = chatRoomElement
      ? this.application.getControllerForElementAndIdentifier(
          chatRoomElement,
          "chat-room"
        )
      : null;

    if (messageListController) {
      // Use the server-rendered HTML if available, otherwise fall back to client rendering
      const messageHtml = data.message_html || this.renderMessage(data);

      // Call the message-list controller's message handling methods
      messageListController.removeNoMessagesPlaceholder();

      // Find the messages container and add the new message
      const messagesContainer =
        messageListController.messagesTarget.querySelector(".space-y-4");

      if (messagesContainer) {
        // Create a temporary container to parse the HTML
        const tempDiv = document.createElement("div");
        tempDiv.innerHTML = messageHtml;

        // Get the actual message element
        const messageElement = tempDiv.firstElementChild;

        if (messageElement) {
          // Check if there's a demarcation line and add message after it
          const demarcationLine = messagesContainer.querySelector(
            '[data-demarcation="new-messages"]'
          );

          if (demarcationLine) {
            // Add message after the demarcation line
            demarcationLine.parentNode.insertBefore(
              messageElement,
              demarcationLine.nextSibling
            );
          } else {
            // No demarcation line, add to end
            messagesContainer.appendChild(messageElement);
          }

          // Mark channel as read since user is viewing it and saw the message
          if (this.subscription && data.channel_id) {
            this.subscription.perform("mark_as_read", {
              channel_id: data.channel_id,
            });
          }

          // Scroll to bottom after adding the message
          if (chatRoomController) {
            setTimeout(() => {
              chatRoomController.scrollToBottom();
            }, 100);
          }
        }
      } else {
        // Messages container not found - likely on a different page layout
      }
    } else {
      // Message-list controller not found - likely on new_dm page or channel list
      // This is expected and not an error
    }
  }

  showMentionNotification(data) {
    // Create a mention notification with special styling
    const notification = document.createElement("div");
    notification.className =
      "bg-teal-50 border border-teal-200 rounded-lg shadow-lg p-4 mb-2 cursor-pointer hover:bg-teal-100 transition-colors";
    notification.innerHTML = `
      <div class="flex items-start gap-3">
        <div class="flex-shrink-0">
          <div class="w-8 h-8 bg-teal-600 text-white rounded-full flex items-center justify-center text-sm font-bold">
            @
          </div>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-sm font-medium text-teal-900">#${
              data.channel_name
            }</span>
            <span class="text-xs text-teal-600">${new Date(
              data.timestamp
            ).toLocaleTimeString()}</span>
            <span class="text-xs bg-teal-200 text-teal-800 px-2 py-1 rounded-full font-medium">
              Mention
            </span>
          </div>
          <p class="text-sm text-teal-700 mb-1">
            <strong>${data.sender_name}</strong> mentioned you: ${
      data.message_preview
    }
          </p>
        </div>
      </div>
    `;

    // Add click handler to navigate to channel
    notification.addEventListener("click", () => {
      window.location.href = `/channels/${data.channel_id}`;
    });

    // Add to notifications container (if it exists)
    this.addToNotificationsContainer(notification);
  }

  addToNotificationsContainer(notification) {
    // Try to find a notifications container, or create a simple toast
    let container = document.querySelector(
      '[data-notifications-target="container"]'
    );

    if (!container) {
      // Create a simple toast container
      container = document.createElement("div");
      container.className = "fixed top-4 right-4 z-50 space-y-2";
      container.setAttribute("data-notifications-target", "container");
      document.body.appendChild(container);
    }

    container.appendChild(notification);

    // Auto-remove after 5 seconds
    setTimeout(() => {
      if (notification.parentNode) {
        notification.parentNode.removeChild(notification);
      }
    }, 5000);
  }

  renderMessage(data) {
    // Create a simple message HTML structure
    // This should match the format expected by the message partial
    return `
      <div class="flex items-start space-x-3 p-4 hover:bg-gray-50">
        <div class="flex-shrink-0">
          <div class="w-8 h-8 bg-purple-500 rounded-full flex items-center justify-center text-white text-sm font-medium">
            ${data.sender_name.charAt(0).toUpperCase()}
          </div>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center space-x-2">
            <p class="text-sm font-medium text-gray-900">${data.sender_name}</p>
            <p class="text-xs text-gray-500">${new Date(
              data.timestamp
            ).toLocaleTimeString()}</p>
          </div>
          <p class="text-sm text-gray-800 mt-1">${data.message_preview}</p>
        </div>
      </div>
    `;
  }

  async markThreadAsRead(channelId, rootMessageId) {
    try {
      const csrfToken = document.querySelector(
        'meta[name="csrf-token"]'
      )?.content;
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
    // Find the message container
    const container = document.querySelector(
      `[data-message-id='${rootMessageId}']`
    );
    if (!container) return;

    // Find or create the "View thread" container
    let threadLinkContainer = container.querySelector(".mt-2");
    if (!threadLinkContainer) {
      // Create the container if it doesn't exist
      threadLinkContainer = document.createElement("div");
      threadLinkContainer.className = "mt-2 flex items-center gap-2";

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
      threadLinkContainer.appendChild(btn);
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

  handleReactionUpdate(data) {
    const currentChannelId = this.getCurrentChannelId();

    // Only update if we're in the same channel
    if (
      currentChannelId &&
      currentChannelId.toString() === data.channel_id.toString()
    ) {
      // Update all instances of this message's reactions (could be in channel view and thread view)
      const containers = document.querySelectorAll(
        `[data-reactions-container="${data.message_id}"]`
      );

      // Parse the new HTML once (might be empty if no reactions)
      const temp = document.createElement("div");
      temp.innerHTML = (data.reactions_html || "").trim();
      const newReactionsSection =
        temp.querySelector(`[data-reactions-container="${data.message_id}"]`) ||
        (temp.textContent.trim() ? temp.firstElementChild : null);

      if (
        newReactionsSection &&
        newReactionsSection.hasAttribute("data-reactions-container")
      ) {
        // There are reactions - update or insert
        if (containers.length > 0) {
          // Update existing containers
          containers.forEach((container) => {
            if (container && container.parentElement) {
              // Clone the new section for each instance
              const clonedSection = newReactionsSection.cloneNode(true);
              container.parentElement.replaceChild(clonedSection, container);
            }
          });
        } else {
          // No existing container - insert into all message instances
          const messageElements = document.querySelectorAll(
            `[data-message-id="${data.message_id}"]`
          );
          messageElements.forEach((messageElement) => {
            // Find the area where reactions should go (the flex container with gap-2)
            const reactionsArea = messageElement.querySelector(
              ".mt-2.flex.items-center.gap-2"
            );
            if (reactionsArea) {
              // Clone and insert the new reactions section
              const clonedSection = newReactionsSection.cloneNode(true);
              reactionsArea.appendChild(clonedSection);
            }
          });
        }
      } else {
        // No reactions - remove existing containers
        containers.forEach((container) => {
          if (container && container.parentElement) {
            container.remove();
          }
        });
      }
    }
  }
}
