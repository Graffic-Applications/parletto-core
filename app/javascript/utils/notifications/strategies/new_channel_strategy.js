import { BaseNotificationStrategy } from "utils/notifications/strategies/base_strategy";

/**
 * Strategy for handling new_channel notifications.
 */
export class NewChannelStrategy extends BaseNotificationStrategy {
  handle(data) {
    // Only handle DM channels for now (regular channels are usually public and users join them)
    if (data.channel_kind === "dm" || data.channel_kind === 2) {
      this.addDMToSidebar(data);
    }
  }

  addDMToSidebar(data) {
    // Find the Direct Messages section in the sidebar
    const sidebar = document.querySelector("aside");
    if (!sidebar) return;

    // Find the h4 with "DIRECT MESSAGES" title (uppercase)
    const dmTitle = Array.from(sidebar.querySelectorAll("h4")).find(
      (el) => el.textContent.trim().toUpperCase() === "DIRECT MESSAGES"
    );

    if (!dmTitle) return;

    // The content area should be in the same parent div as the title
    const sectionContainer = dmTitle.closest("div");
    if (!sectionContainer) return;

    // Find existing DM links or the "No recent DMs" text
    let contentArea = null;

    // First, try to find an existing DM link (they have @ symbol in a span)
    const allLinks = sectionContainer.querySelectorAll('a[href*="/channels/"]');
    const existingDMLink = Array.from(allLinks).find((link) => {
      const spans = link.querySelectorAll("span");
      return Array.from(spans).some((span) => span.textContent.includes("@"));
    });

    if (existingDMLink) {
      // Find the container that holds all DM links
      contentArea = existingDMLink.parentElement;
    } else {
      // Look for "No recent DMs" text
      const noDMsText = Array.from(sectionContainer.querySelectorAll("*")).find(
        (el) => el.textContent.trim() === "No recent DMs"
      );
      if (noDMsText) {
        contentArea = noDMsText.parentElement;
        noDMsText.remove();
      } else {
        // Create a new container if needed
        contentArea = document.createElement("div");
        sectionContainer.appendChild(contentArea);
      }
    }

    if (!contentArea) {
      console.warn("Could not find Direct Messages content area in sidebar");
      return;
    }

    // Check if this DM already exists in the sidebar
    const existingLink = contentArea.querySelector(
      `a[href="/channels/${data.channel_id}"]`
    );
    if (existingLink) {
      // DM already exists, don't add it again
      return;
    }

    // Create the DM link element
    const dmLink = document.createElement("a");
    dmLink.href = `/channels/${data.channel_id}`;
    dmLink.className =
      "flex items-center px-4 py-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition-colors relative";
    dmLink.innerHTML = `
      <span class="mr-2 text-sm h-4 w-4 flex items-center justify-center text-gray-400">@</span>
      <span class="flex-1 text-sm font-medium">${this.escapeHtml(
        data.dm_display_name || "Direct Message"
      )}</span>
      <span id="badge-channel-${data.channel_id}" 
            data-turbo-permanent 
            data-notifications-target="unreadBadge" 
            data-channel-id="${data.channel_id}" 
            class="!bg-teal-500 !text-white text-xs w-5 h-5 rounded-full flex items-center justify-center ml-2 hidden" 
            style="background-color: #14b8a6 !important; color: white !important;">0</span>
    `;

    // Insert at the beginning of the content area (most recent first)
    if (contentArea.firstChild) {
      contentArea.insertBefore(dmLink, contentArea.firstChild);
    } else {
      contentArea.appendChild(dmLink);
    }

    // Limit to 5 DMs (matching server-side limit)
    const dmLinks = contentArea.querySelectorAll("a[href*='/channels/']");
    if (dmLinks.length > 5) {
      // Remove the oldest (last) DM
      dmLinks[dmLinks.length - 1].remove();
    }
  }

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }
}
