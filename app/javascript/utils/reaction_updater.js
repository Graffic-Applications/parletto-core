/**
 * Shared utility for updating reaction displays across the application.
 * Handles updating reaction containers for messages that may appear in multiple views
 * (e.g., channel view and thread view).
 *
 * @param {number|string} messageId - The ID of the message whose reactions to update
 * @param {string} html - The HTML string containing the updated reactions section
 */
export function updateReactionsDisplay(messageId, html) {
  // Update all instances of this message's reactions (could be in channel view and thread view)
  const containers = document.querySelectorAll(
    `[data-reactions-container="${messageId}"]`
  );

  // Parse the new HTML once
  const temp = document.createElement("div");
  temp.innerHTML = html.trim();
  const newReactionsSection =
    temp.querySelector(`[data-reactions-container="${messageId}"]`) ||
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
        `[data-message-id="${messageId}"]`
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
