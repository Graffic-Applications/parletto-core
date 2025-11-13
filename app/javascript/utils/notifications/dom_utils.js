/**
 * DOM manipulation utilities for notification handling.
 * Extracted from notifications_controller.js to reduce complexity and improve maintainability.
 */

/**
 * Finds the thread badge element for a given root message ID.
 * @param {string|number} rootMessageId - The root message ID
 * @returns {HTMLElement|null} The badge element or null if not found
 */
export function findThreadBadge(rootMessageId) {
  const container = document.querySelector(
    `[data-message-id='${rootMessageId}']`
  );
  if (!container) return null;

  const threadLinkContainer = container.querySelector(
    "[data-thread-link-container]"
  );
  if (!threadLinkContainer) return null;

  const btn = threadLinkContainer.querySelector(
    "button[data-controller*='thread-panel']"
  );
  if (!btn) return null;

  return btn.querySelector("span.inline-flex.bg-teal-600");
}

/**
 * Creates or updates a thread badge element.
 * @param {HTMLElement} button - The button element to attach the badge to
 * @param {number} unreadCount - The unread count to display
 * @returns {HTMLElement} The badge element
 */
export function createOrUpdateThreadBadge(button, unreadCount) {
  let badge = button.querySelector("span.inline-flex.bg-teal-600");

  if (!badge) {
    badge = document.createElement("span");
    badge.className =
      "ml-1 inline-flex items-center justify-center text-[10px] px-1.5 py-0.5 rounded-full bg-teal-600 text-white";
    button.appendChild(badge);
  }

  badge.textContent = unreadCount.toString();
  badge.classList.remove("hidden");
  badge.style.display = "";

  return badge;
}

/**
 * Hides a thread badge element.
 * @param {HTMLElement} badge - The badge element to hide
 */
export function hideThreadBadge(badge) {
  if (badge) {
    badge.classList.add("hidden");
    badge.style.display = "none";
  }
}

/**
 * Gets the thread button element for a given root message ID.
 * @param {string|number} rootMessageId - The root message ID
 * @returns {HTMLElement|null} The button element or null if not found
 */
export function getThreadButton(rootMessageId) {
  const container = document.querySelector(
    `[data-message-id='${rootMessageId}']`
  );
  if (!container) return null;

  const threadLinkContainer = container.querySelector(
    "[data-thread-link-container]"
  );
  if (!threadLinkContainer) return null;

  return threadLinkContainer.querySelector(
    "button[data-controller*='thread-panel']"
  );
}

/**
 * Checks if a thread panel is currently open for a given root message ID.
 * @param {string|number} rootMessageId - The root message ID to check
 * @returns {boolean} True if the thread panel is open
 */
export function isThreadPanelOpen(rootMessageId) {
  const panelRoot = document.querySelector('[data-thread-panel-root="true"]');
  if (!panelRoot) return false;

  const openRootMessageId = panelRoot.dataset.threadPanelRootMessageIdValue;
  return openRootMessageId === rootMessageId?.toString();
}

/**
 * Gets the current channel ID from the page.
 * @param {object} application - The Stimulus application instance
 * @returns {number|null} The current channel ID or null if not found
 */
export function getCurrentChannelId(application) {
  // Try to find the current channel ID from the channel controller
  const channelElement = document.querySelector('[data-controller*="channel"]');

  if (channelElement) {
    const channelController = application.getControllerForElementAndIdentifier(
      channelElement,
      "channel"
    );
    if (channelController && channelController.channelIdValue) {
      return channelController.channelIdValue;
    }
  }

  // Fallback: try to extract from URL
  const pathMatch = window.location.pathname.match(/\/channels\/(\d+)/);
  return pathMatch ? parseInt(pathMatch[1]) : null;
}

/**
 * Finds the message list controller element.
 * @param {object} application - The Stimulus application instance
 * @returns {object|null} The message list controller or null if not found
 */
export function getMessageListController(application) {
  const messageListElement = document.querySelector(
    '[data-controller*="message-list"]'
  );
  if (!messageListElement) return null;

  return application.getControllerForElementAndIdentifier(
    messageListElement,
    "message-list"
  );
}

/**
 * Finds the channel controller element.
 * @param {object} application - The Stimulus application instance
 * @returns {object|null} The channel controller or null if not found
 */
export function getChannelController(application) {
  const channelElement = document.querySelector('[data-controller*="channel"]');
  if (!channelElement) return null;

  return application.getControllerForElementAndIdentifier(
    channelElement,
    "channel"
  );
}

/**
 * Gets the timestamp for a message element.
 * Tries data-timestamp attribute first, then falls back to message ID.
 * @param {HTMLElement} messageElement - The message element
 * @returns {number} Timestamp (ISO string or message ID as fallback)
 */
function getMessageTimestamp(messageElement) {
  // Try to get timestamp from data attribute
  const timestamp = messageElement.getAttribute("data-timestamp");
  if (timestamp) {
    return new Date(timestamp).getTime();
  }

  // Fallback: use message ID as proxy for ordering
  // (newer messages generally have higher IDs)
  const messageId = messageElement.getAttribute("data-message-id");
  return messageId ? parseInt(messageId, 10) : 0;
}

/**
 * Inserts a message element into the messages container in chronological order.
 * @param {HTMLElement} messageElement - The message element to insert
 * @param {HTMLElement} messagesContainer - The container to insert into
 * @param {string|Date|null} timestamp - Optional timestamp for the new message (ISO string or Date)
 */
export function appendMessageToContainer(
  messageElement,
  messagesContainer,
  timestamp = null
) {
  // Store timestamp as data attribute for future comparisons
  if (timestamp) {
    const timestampValue =
      timestamp instanceof Date ? timestamp.toISOString() : timestamp;
    messageElement.setAttribute("data-timestamp", timestampValue);
  }

  // Check if there's a demarcation line
  const demarcationLine = messagesContainer.querySelector(
    '[data-demarcation="new-messages"]'
  );

  let insertionContainer = messagesContainer;
  let insertionPoint = null;

  if (demarcationLine) {
    // If there's a demarcation line, we need to insert in the "new messages" section
    // Find the container after the demarcation line
    const newMessagesContainer = demarcationLine.nextElementSibling;
    if (newMessagesContainer) {
      insertionContainer = newMessagesContainer;
    } else {
      // No container after demarcation, insert right after it
      insertionPoint = demarcationLine.nextSibling;
      insertionContainer = demarcationLine.parentNode;
    }
  }

  // If we have a timestamp, try to find the correct insertion position
  if (timestamp && insertionPoint === null) {
    const newMessageTime = new Date(timestamp).getTime();
    const existingMessages = Array.from(
      insertionContainer.querySelectorAll("[data-message-id]")
    );

    // Find the first message that is newer than this one
    for (let i = 0; i < existingMessages.length; i++) {
      const existingMessage = existingMessages[i];
      const existingTime = getMessageTimestamp(existingMessage);

      // If this message is older than the new message, insert before it
      if (existingTime > newMessageTime) {
        insertionPoint = existingMessage;
        break;
      }
    }
  }

  // Insert at the correct position
  if (insertionPoint) {
    insertionContainer.insertBefore(messageElement, insertionPoint);
  } else {
    // No specific position found, append to end
    insertionContainer.appendChild(messageElement);
  }
}

/**
 * Parses HTML string into a DOM element.
 * @param {string} html - The HTML string to parse
 * @returns {HTMLElement|null} The parsed element or null
 */
export function parseHtmlElement(html) {
  const temp = document.createElement("div");
  temp.innerHTML = html;
  return temp.firstElementChild;
}

/**
 * Creates a notification container if it doesn't exist.
 * @returns {HTMLElement} The notification container
 */
export function ensureNotificationContainer() {
  let container = document.querySelector(
    '[data-notifications-target="container"]'
  );

  if (!container) {
    container = document.createElement("div");
    container.className = "fixed top-4 right-4 z-50 space-y-2";
    container.setAttribute("data-notifications-target", "container");
    document.body.appendChild(container);
  }

  return container;
}

/**
 * Removes a notification element after a delay.
 * @param {HTMLElement} notification - The notification element to remove
 * @param {number} delay - Delay in milliseconds (default: 5000)
 */
export function autoRemoveNotification(notification, delay = 5000) {
  setTimeout(() => {
    if (notification.parentNode) {
      notification.parentNode.removeChild(notification);
    }
  }, delay);
}
